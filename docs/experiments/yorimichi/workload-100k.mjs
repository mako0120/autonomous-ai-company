// Zero-dependency, pure workload sizing. This does NOT run a socket load test.
import {pathToFileURL} from 'node:url';

export function workload({users=100000, seconds=10800, intervalSeconds=10, chars=40, bytesPerChar=3, outboundOverheadBytes=136, echoToSender=false}={}) {
  const values={users,seconds,intervalSeconds,chars,bytesPerChar,outboundOverheadBytes};
  for(const [name,value] of Object.entries(values)){
    if(!Number.isSafeInteger(value)||value<0)throw new RangeError(name+' must be a nonnegative safe integer');
  }
  if(users<2||users%2!==0||seconds===0||intervalSeconds===0||chars===0||bytesPerChar===0)throw new RangeError('invalid paired workload');
  if(seconds%intervalSeconds!==0)throw new RangeError('duration must be divisible by interval');
  if(typeof echoToSender!=='boolean')throw new TypeError('echoToSender must be boolean');
  const rounds=BigInt(seconds/intervalSeconds), u=BigInt(users);
  const messages=u*rounds;
  const peerDeliveries=messages;
  const outboundDeliveries=messages*(echoToSender?2n:1n);
  const payloadBytes=BigInt(chars)*BigInt(bytesPerChar);
  const outboundBytes=outboundDeliveries*(payloadBytes+BigInt(outboundOverheadBytes));
  const rates={messagesPerSecond:messages/BigInt(seconds),peerDeliveriesPerSecond:peerDeliveries/BigInt(seconds)};
  return {users,rooms:users/2,seconds,intervalSeconds,rounds:rounds.toString(),
    messages:messages.toString(),peerDeliveries:peerDeliveries.toString(),
    outboundDeliveries:outboundDeliveries.toString(),payloadBytesPerMessage:payloadBytes.toString(),
    assumedOutboundBytesPerDelivery:(payloadBytes+BigInt(outboundOverheadBytes)).toString(),
    outboundBytes:outboundBytes.toString(),...Object.fromEntries(Object.entries(rates).map(([k,v])=>[k,v.toString()])),
    warning:'Analytical estimate only. Overhead excludes actual TLS/TCP/IP, ACK, reads, retries and photos. No socket capacity verified.'};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(workload(),null,2));
