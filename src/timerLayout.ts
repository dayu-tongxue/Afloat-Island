/** The readout owns the space left after the two fixed 44px controls and gaps. */
export function timerFontSize(width:number,height:number,widthAt56:number) {
  const fit=Math.min(56,height,widthAt56>0 ? 56*width/widthAt56 : 56);
  return Math.max(32,Math.floor(fit*100)/100);
}
