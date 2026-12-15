# Total local fleet process group failure and cold restart. Not a physical PC failure.
import os,signal,subprocess,time,json,urllib.request,urllib.error
from pathlib import Path
root=Path(__file__).resolve().parent
ports=[18860,18861]; gateway=18859; base=f'http://127.0.0.1:{gateway}'
env={**os.environ,'YORIMICHI_SHARDS':'2','YORIMICHI_MAX_SESSIONS':'1000','YORIMICHI_BASE_PORT':str(ports[0]),'YORIMICHI_GATEWAY_PORT':str(gateway)}
profile={'mode':'random','region':'none','sameRegion':False,'language':'ja','interests':[],'intent':'any'}
proc=None; checks=0; requests=0
def ck(ok,label):
 global checks
 assert ok,label
 checks+=1;print('PASS',label,flush=True)
def get(url,body=None,token=None):
 global requests
 requests+=1
 headers={} if body is None else {'Content-Type':'application/json','Origin':url.rsplit('/',1)[0]}
 if token:headers['Authorization']='Bearer '+token
 req=urllib.request.Request(url,data=None if body is None else json.dumps(body,ensure_ascii=False).encode(),headers=headers)
 try:
  with urllib.request.urlopen(req,timeout=1) as r:return r.status,json.load(r)
 except urllib.error.HTTPError as e:return e.code,json.load(e)
def until(fn,seconds=8):
 start=time.monotonic()
 while time.monotonic()-start<seconds:
  try:
   if fn():return time.monotonic()-start
  except OSError:pass
  time.sleep(.02)
 raise AssertionError('timeout')
def launch():
 global proc
 proc=subprocess.Popen(['node',str(root/'local-fleet.mjs')],env=env,start_new_session=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 return until(lambda:get(base+'/status')[1]['complete'])
def kill():
 global proc
 if proc is None:return 0
 os.killpg(proc.pid,signal.SIGKILL);proc.wait(timeout=5);proc=None
 def down():
  for port in [gateway,*ports]:
   try:get(f'http://127.0.0.1:{port}/'+('status' if port==gateway else 'presence'))
   except OSError:continue
   return False
  return True
 return until(down)
def action(u,a,**extra):
 port,tok=u;return get(f'http://127.0.0.1:{port}/action',{'action':a,**extra},tok)
def session(port):
 code,x=get(f'http://127.0.0.1:{port}/session',{'adult':True,'profile':profile});ck(code==200 and bool(x.get('token')),'new session');return port,x['token']
def pair(port):
 a,b=session(port),session(port);ck(action(a,'join')[1]['state']=='waiting','waiting');x=action(b,'join')[1];rid=x['roomId'];ck(x['state']=='matched' and x['messages']==[],'fresh match');ck(action(a,'status')[1]['roomId']==rid,'reciprocal');return a,b,rid
def exchange(pair,msg):
 a,b,rid=pair;ck(action(a,'send',roomId=rid,text=msg)[0]==200,'send accepted');x=action(b,'status')[1];ck(x['messages'][-1]['text']==msg,'received');ck(action(b,'ack',roomId=rid,through=x['receiveThrough'],compact=True)[0]==200,'ack')
try:
 firstBoot=launch();old=[pair(p) for p in ports]
 for x in old:exchange(x,'障害前の会話')
 ck(get(base+'/status')[1]['onlineSessions']==4,'four connected before loss')
 t=time.monotonic();down=kill();ck(True,'all gateway and worker ports closed');boot=launch();elapsed=time.monotonic()-t
 ck(get(base+'/status')[1]['onlineSessions']==0,'no stale sessions after restart')
 for a,b,rid in old:
  for u in [a,b]:ck(action(u,'status')[0]==401,'old credential rejected');ck(action(u,'send',roomId=rid,text='old')[0]==401,'old send rejected')
 fresh=[pair(p) for p in ports]
 for i,x in enumerate(fresh):
  ck(x[2]!=old[i][2],'new room identifier');exchange(x,'復旧後の会話')
 ck(get(base+'/status')[1]['onlineSessions']==4,'new service available')
 print('RESULT',json.dumps({'checks':checks,'requests':requests,'initialBootMs':round(firstBoot*1000),'allPortsDownMs':round(down*1000),'coldBootMs':round(boot*1000),'stopToReadyMs':round(elapsed*1000),'oldRoomsLost':2,'oldTokensRejected':4,'newRooms':2,'physicalHostFailure':False,'manualRelaunch':True},ensure_ascii=False),flush=True)
finally:kill()
