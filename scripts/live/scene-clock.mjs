// Wait for each frame to be consumed so a busy Studio cannot queue stale frames.
let next=0;
self.onmessage=()=>{
 const now=performance.now();
 next=Math.max(next+1000/30,now);
 setTimeout(()=>self.postMessage(1),next-now);
};
