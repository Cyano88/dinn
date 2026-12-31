// One original stage character. Its hands, props and expression move independently.
export function intermission(ctx,scene,seconds,title,topic,art,countdown,clip){
 const x=ctx;
 x.save();
 const portrait=x.canvas.height>x.canvas.width;
 const scale=x.canvas.width/(portrait?720:1280);
 x.scale(scale,scale);
 x.fillStyle='#f6f4e9';x.fillRect(0,0,portrait?720:1280,portrait?1280:720);
 const ink='#142f25',mint='#a0e1ba',orange='#ff916a';
 function box(a,b,w,h,r,c){
  x.beginPath();x.roundRect(a,b,w,h,r);x.fillStyle=c;x.fill();
 }
 function dot(a,b,r,c){x.beginPath();x.arc(a,b,r,0,Math.PI*2);x.fillStyle=c;x.fill()}
 function text(s,a,b,size,c=ink){
  x.fillStyle=c;x.font='bold '+size+'px "Plus Jakarta Sans", sans-serif';x.fillText(s,a,b,570);
 }
 const t=seconds*2.5,beat=Math.sin(t);
 const start=scene==='intro';
 text('Dinn LIVE',86,108,30);
 if(title!=='Dinn LIVE')text(title,86,275,27);
 text(start?'Starting soon':'Back in a bit',82,373,78);
 if(start)text(countdown?'0'+Math.floor(countdown/60)+':'+String(countdown%60).padStart(2,'0'):'Getting ready',86,470,48);
 else for(let i=0;i<3;i++)dot(100+i*34,442+6*Math.sin(t*2-i),9,ink);
 x.save();
 if(portrait)x.translate(-597,510);
 const square=clip?.readyState>=2&&clip.videoWidth===clip.videoHeight;
 box(695,square?97.5:60,525,square?525:600,78,'#c7e9d6');x.clip();
 if(clip?.readyState>=2){
  const scale=Math.min(525/clip.videoWidth,600/clip.videoHeight);
  const w=clip.videoWidth*scale,h=clip.videoHeight*scale;
  x.fillStyle='#172a23';x.fillRect(695,60,525,600);
  x.drawImage(clip,695+(525-w)/2,60+(600-h)/2,w,h);
  x.restore();x.restore();return;
 }
 if(art)x.drawImage(art,695,60,525,600);
 else for(let i=0;i<6;i++)dot(794+79*i,174+38*Math.sin(t/2+i),i%2?9:14,i%2?orange:'#fcfaf2');
 x.translate(960,470);
 box(-144,-80,288,255,84,ink);
 x.save();x.translate(0,6*beat);x.rotate(.045*beat);
 box(-146,-240,292,235,92,ink);
 box(-128,-224,256,199,80,mint);
 box(-110,-195,220,129,55,ink);
 const blink=seconds%3.7<.13;
 for(const side of [-1,1]){
  box(side*55-10+7*beat,-144,21,blink?4:36,10,'#fbfaed');
  box(side*151-16,-155,32,89,15,orange);
 }
 x.restore();
 box(-280,112,560,95,10,'#578068');
 const game=/gaming|games?|esports/i.test(topic);
 const date=/dating|romance|love/i.test(topic);
 const sport=/sports?|football|basketball/i.test(topic);
 if(game){
  x.rotate(.12*beat);box(-121,0,242,85,40,'#fcfaf2');
  box(-80,35,44,12,4,ink);box(-64,19,12,44,4,ink);
  dot(60,47,10,beat>0?mint:orange);dot(89,28,10,beat<0?mint:orange);
 }else if(date){
  for(let i=0;i<3;i++)text('♥',-95+i*73,72-(seconds*63+i*95)%300,48,'#f36569');
  box(-114,0,228,110,16,'#fcfaf2');text('♥',-26,72,60,'#f36569');
 }else if(sport){
  x.save();x.translate(99*beat,28-28*Math.abs(beat));x.rotate(t);
  dot(0,0,61,orange);box(-60,-3,120,6,2,ink);box(-3,-60,6,120,2,ink);x.restore();
 }else{
  // The host flips through the week's updates at a laptop.
  x.save();x.translate(93,-11);x.rotate(.2+.12*beat);
  box(-48,-53,99,122,9,'#fffdf5');
  for(let i=0;i<4;i++)box(-33,-31+i*21,65-i*6,7,3,i?ink:orange);
  x.restore();box(-182,-24,238,136,18,'#679c86');dot(-63,41,21,mint);
 }
 for(const side of [-1,1])dot(side*134,47+side*beat*15,31,mint);
 x.restore();x.restore();
}
