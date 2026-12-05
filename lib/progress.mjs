import {createHash} from 'node:crypto';

const windowSize=16;
const repeats=4;

function signature(action,evidence) {
  const {note,summary,seconds,verifyAfter,...operation}=action;
  // A new explanation, timeout or self-reported checkpoint is not evidence of progress.
  if(['click','drag'].includes(operation.action))operation.button??=1;
  if(operation.action==='click')operation.count??=1;
  return createHash('sha256').update(JSON.stringify([operation,evidence])).digest('base64url').slice(0,22);
}

export function observeProgress(history,action,evidence='') {
  const window=[...JSON.parse(history||'[]'),signature(action,evidence)].slice(-windowSize);
  for(let size=1;size<=windowSize/repeats;size++){
    const tail=window.slice(-size*repeats);
    if(tail.length===size*repeats&&tail.every((value,index)=>value===tail[index%size]))
      return {history:JSON.stringify(window),cycle:size};
  }
  return {history:JSON.stringify(window),cycle:0};
}

export function toolEvidence(result) {
  const clean=value=>String(value??'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'')
    .replace(/^\[?\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\]?[ \t]*/gm,'').trim();
  return JSON.stringify([result.code,clean(result.stdout),clean(result.stderr),Boolean(result.truncated)]);
}
