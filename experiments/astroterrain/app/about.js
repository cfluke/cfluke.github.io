document.addEventListener('DOMContentLoaded',()=>{
 const dialog=document.getElementById('astroterrain-about');
 const open=document.getElementById('astroterrain-about-open');
 const close=document.getElementById('astroterrain-about-close');
 if(!dialog||!open||!close)return;
 open.addEventListener('click',()=>{if(!dialog.open)dialog.showModal()});
 close.addEventListener('click',()=>dialog.close());
 dialog.addEventListener('click',e=>{
  if(e.target!==dialog)return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
 });
});
