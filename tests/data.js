let sd=11;const R=()=>(sd=sd*16807%2147483647)/2147483647;
const N=240,D=[];let p=100;for(let i=0;i<N;i++){const o=p;p+= (R()-.48)*3+Math.sin(i/18)*.7;const c=p;D.push({time:1700000000+i*86400,open:o,close:c,high:Math.max(o,c)+R()*2,low:Math.min(o,c)-R()*2,value:c,v:R()*100});}
