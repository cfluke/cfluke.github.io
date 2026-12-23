// Constrained, deterministic interpreter. No network calls or model access.
(function(){'use strict';
 const patterns=[
  ['undo', /\b(undo|go back|previous (step|action)|reverse that)\b/],
  ['reset', /\b(reset|start (again|over)|restore defaults|clear changes)\b/],
  ['compare', /\b(compare|side.by.side|split view|show (the )?original)\b/],
  ['single', /\b(single (image|view)|stop compar(ing|ison)|hide (the )?comparison|exit compare)\b/],
  ['asinh', /\b(asinh|inverse hyperbolic sine)\b/],
  ['log', /\b(logarithm(ic)?|log stretch|log scale)\b/],
  ['linear', /\b(linear|normal (scale|stretch))\b/],
  ['relief', /\b(relief|terrain|landscape|topograph(ic|y)|shaded surface)\b/],
  ['invert', /\b(invert|negative|reverse (the )?intensit(y|ies))\b/],
  ['greyscale', /\b(gr[ae]yscale|black and white|monochrome|remove colo(u)?r)\b/],
  ['warm', /\b(warm|warmer|orange palette|red palette)\b/],
  ['cool', /\b(cool|cooler|blue palette)\b/],
  ['contrast_up', /\b(increase|raise|more|boost|higher)\b.{0,25}\bcontrast\b|\bcontrast\b.{0,25}\b(up|higher|more)\b/],
  ['contrast_down', /\b(decrease|reduce|lower|less)\b.{0,25}\bcontrast\b|\bcontrast\b.{0,25}\b(down|lower|less)\b/],
  ['unsmooth', /\b(unsmooth|remove smoothing|sharpen|less smoothing)\b/],
  ['smooth', /\b(smooth|smoothing|soften|denoise|less nois(y|e))\b/]
 ];
 function interpret(text){
  if(typeof text!=='string'||text.length>500)return {action:'none'};
  const s=text.toLowerCase().replace(/[’']/g,'').trim();
  for(const [action,re] of patterns)if(re.test(s))return {action};
  return {action:'none'};
 }
 window.SagredoRules={interpret};
})();
