'use strict';
function create(getWindow){
 let jobs=new Map(),previous=null,lastWindow=null;
 function show(){
  const win=getWindow(); if(!win||win.isDestroyed())return;
  const x=[...jobs.values()].sort((a,b)=>b.priority-a.priority)[0];
  const value=x?.value??-1;if(lastWindow===win&&previous===value)return;lastWindow=win;previous=value;
  try{win.setProgressBar(value,value>1?{mode:'indeterminate'}:value<0?{mode:'none'}:{mode:'normal'});}catch{}
 }
 function begin(priority){
  const token=Symbol(), j={value:2,priority};jobs.set(token,j);show();
  return {unknown(){if(jobs.has(token)){j.value=2;show();}},set(got,total){if(!jobs.has(token))return; j.value=Number.isFinite(got)&&got>=0&&Number.isFinite(total)&&total>0?Math.min(got/total,1):2;show();},done(){if(jobs.delete(token))show();}};
 }
 async function track(priority,work){const job=begin(priority);try{return await work(job);}finally{job.done();}}
 return {begin,track,show};
}
module.exports={create};
