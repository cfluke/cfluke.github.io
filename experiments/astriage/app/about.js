// Astriage About modal. Separate from the exploration code.
document.addEventListener('DOMContentLoaded',()=>{
  const dialog=document.getElementById('astriage-about');
  const open=document.getElementById('astriage-about-open');
  const close=document.getElementById('astriage-about-close');
  if(!dialog||!open||!close)return;
  open.addEventListener('click',()=>{if(!dialog.open)dialog.showModal()});
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
});
