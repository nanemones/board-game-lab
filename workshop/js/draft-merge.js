'use strict';
// Merge two edits from the same acknowledged revision. The authoritative
// roster, owner and review always come from the server. All inputs are JSON.
(function () {
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const equal = (a,b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  const object = x => x && typeof x === 'object' && !Array.isArray(x);
  const valid = key => !['__proto__','prototype','constructor'].includes(key);
  const get = (obj,path) => path.reduce((item,key)=>item?.[key],obj);
  const samePath = (a,b) => a.length === b.length && a.every((k,i)=>k===b[i]);
  const atOrBelow = (a,b) => a.length >= b.length && b.every((k,i)=>k===a[i]);

  // Work in Unicode code points. Combine distinct spans, never splice two
  // alternative replacements of the same text into an invented answer.
  function span(source, value) {
    let i=0, j=0;
    while (i<source.length && source[i]===value[i]) i++;
    while (j<Math.min(source.length,value.length)-i && source[source.length-j-1]===value[value.length-j-1]) j++;
    return { start:i, end:source.length-j, text:value.slice(i,value.length-j) };
  }
  function mergeText(base,mine,theirs) {
    const src = Array.from(base);
    const [x,y] = [mine,theirs].map(v=>span(src,Array.from(v))).sort((a,b)=>a.start-b.start);
    if (x.end > y.start || x.start === y.start) return;
    return src.slice(0,x.start).concat(x.text,src.slice(x.end,y.start),y.text,src.slice(y.end)).join('');
  }
  function merge(base,local,remote,waiting=[]) {
    const conflicts=[];
    function hold(path,mine) {
      conflicts.push(path);
      return mine;
    }
    function visit(b,l,r,path) {
      if (equal(l,r)) return l;
      if (waiting.some(p=>samePath(p,path))) return hold(path,l);
      const pending = waiting.some(p=>atOrBelow(p,path));
      if (!pending && equal(l,b)) return r;
      if (!pending && equal(r,b)) return l;
      const field=path[path.length-1];
      if (path.length===1 && field==='currentStep') return Math.max(l||1,r||1);
      if (path[0]==='artAssets' && path.length===2) return hold(path,l);
      if (object(l) && object(r) && (object(b) || b===undefined)) {
        const out={};
        for (const key of new Set([...Object.keys(l),...Object.keys(r)])) {
          if (!valid(key)) continue;
          const v=visit(b?.[key],l[key],r[key],[...path,key]);
          if (v!==undefined) out[key]=v;
        }
        return out;
      }
      if (Array.isArray(l) && Array.isArray(r) && Array.isArray(b)) {
        if (field==='terrainCells') {
          const byCell = list => Object.fromEntries(list.map(t=>[t.r+','+t.c,t]));
          const [before,mine,theirs]=[b,l,r].map(byCell);
          const cells=[];
          for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
            if (!equal(mine[k],theirs[k]) && !equal(mine[k],before[k]) && !equal(theirs[k],before[k])) return hold(path,l);
            const cell=equal(mine[k],before[k]) ? theirs[k] : mine[k];
            if (cell) cells.push(cell);
          }
          return cells;
        }
        if (field==='playtests' && [l,r].every(x=>x.length>=b.length && equal(b,x.slice(x.length-b.length)))) {
          return l.slice(0,l.length-b.length).filter(e=>!r.some(t=>equal(t,e))).concat(r);
        }
        // Stable component slots only. Deletion/reordering must not shift
        // another child's edit onto the wrong animal or card.
        if (b.length===l.length && l.length===r.length && b.every((v,i)=>object(v) &&
            object(l[i]) && object(r[i]) && v.id===l[i].id && v.id===r[i].id)) {
          return b.map((v,i)=>visit(v,l[i],r[i],[...path,i]));
        }
      }
      if ((path[0]==='world' || field==='customRuleNotes' ||
          ['story','ecoNote','reason','effectText','ecoMeaning','ability'].includes(field)) &&
          !['theme','ecoTopic'].includes(field) && [b,l,r].every(v=>typeof v==='string')) {
        const merged=mergeText(b,l,r);
        if (merged!==undefined) return merged;
      }
      return hold(path,l);
    }
    const result = clone(remote);
    const design = ['templateId','answers','components','componentBackups','printOptions','artAssets','customRuleNotes'];
    const switching = local.templateId!==base.templateId || remote.templateId!==base.templateId;
    const changed = obj=>design.some(k=>!equal(obj[k],base[k]));
    const unsafe = switching && changed(local) && changed(remote) && design.some(k=>!equal(local[k],remote[k]));
    for (const k of [...design,'world','currentStep','playtests','versions','version']) {
      const value = unsafe && design.includes(k) && !equal(local[k],remote[k]) ?
        hold([k],local[k]) : visit(base[k],local[k],remote[k],[k]);
      if (value===undefined) delete result[k];
      else result[k]=clone(value);
    }
    if (local.status==='submitted' && base.status!==local.status && base.status===remote.status) result.status=local.status;
    return { value:result, conflicts };
  }
  // Exclude only the disputed fields from the next save; all other work
  // continues syncing while the authors compare the two versions.
  function replace(target,source,paths) {
    const out=clone(target);
    for (const path of paths) {
      if (!path.length || !path.every(valid)) throw Error('無法對照欄位');
      const parent=get(out,path.slice(0,-1)), key=path[path.length-1];
      if (!parent) throw Error('配件已變動，請保留備份。');
      const value=get(source,path);
      if (value===undefined) delete parent[key];
      else parent[key]=clone(value);
    }
    return out;
  }
  window.DraftMerge={merge,replace,equal,get,clone};
})();
