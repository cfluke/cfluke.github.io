(function(){'use strict';
 const config=window.SAGREDOVIS_CONFIG||{publicSite:true,defaultMode:'rules'};
 const select=document.getElementById('interpreterMode');
 const badge=document.getElementById('modeBadge');
 const geminiOption=select&&select.querySelector('option[value="gemini"]');
 const publicSite=config.publicSite===true;
 if(geminiOption){geminiOption.disabled=publicSite;geminiOption.textContent=publicSite?'Gemini · unavailable on GitHub Pages':'Gemini · local server';}
 const modes={rules:window.SagredoRules,gemini:publicSite?null:window.SagredoGemini};
 function setMode(mode){
  if(!modes[mode])mode='rules';
  window.SAGREDOVIS_MODE=mode;
  window.SagredoInterpreter=modes[mode];
  if(select)select.value=mode;
  if(badge){badge.className='mode-badge '+mode;badge.textContent=mode==='rules'?'Rules mode · no AI':'Gemini mode · local AI';}
 }
 setMode(publicSite?'rules':config.defaultMode);
 if(select)select.addEventListener('change',()=>setMode(select.value));
})();
