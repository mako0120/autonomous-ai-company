// Capacity arithmetic only, NOT a socket/load benchmark.
function capacityModel({users,shards=256,socketsPerShard=512,minutes=20,textPerUser=30,photosPerUser=2,photoKB=100}){
 if(![users,shards,socketsPerShard,minutes,textPerUser,photosPerUser,photoKB].every(x=>Number.isSafeInteger(x)&&x>=0)||shards===0||socketsPerShard===0||minutes===0)throw Error("invalid scenario");
 const allocated=new Uint32Array(shards);
 for(let i=0;i<users;i++)allocated[i%shards]++;
 const max=Math.max(...allocated),text=users*textPerUser,photos=users*photosPerUser;
 return {users,shards,maxPerShard:max,modelFits:max<=socketsPerShard,roomCeiling:Math.floor(users/2),pollRequests:users*minutes*60/2,wsUpgrades:users,doMessageRequestUnits:Math.ceil((text+photos)/20),photoTransferGB:photos*photoKB*1000*2/1e9,photoUploadGB:photos*photoKB*1000/1e9};
}
const r=capacityModel({users:100000});console.log(JSON.stringify(r,null,2));if(!r.modelFits||r.roomCeiling!==50000||r.maxPerShard!==391)process.exitCode=1;
