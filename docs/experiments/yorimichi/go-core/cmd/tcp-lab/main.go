// Loopback-only TCP baseline. Not WebSocket or a public transport.
package main

import (
 "bufio"
 "encoding/json"
 "errors"
 "flag"
 "fmt"
 "log"
 "net"
 "os"
 "sync"
 "sync/atomic"
 "time"

 "yorimichi.local/core/session"
)

const address = "127.0.0.1:8797"
const frameLimit = 16384

type request struct {
 ID uint64 `json:"id"`
 Method string `json:"method"`
 Data session.Request `json:"data"`
}
type reply struct {
 ID uint64 `json:"id,omitempty"`
 Changed bool `json:"changed,omitempty"`
 Error bool `json:"error,omitempty"`
 Result json.RawMessage `json:"result,omitempty"`
}
func readFrame(r *bufio.Reader, dst any) error {
 b,err:=r.ReadSlice('\n');if err!=nil{return err}
 return json.Unmarshal(b,dst)
}
func serveOne(c net.Conn,h *session.Hub) {
 defer c.Close()
 id,err:=h.Connect();if err!=nil{return}
 defer h.Disconnect(id)
 notices,err:=h.Watch(id);if err!=nil{return}
 var mu sync.Mutex
 write:=func(r reply)error{
  mu.Lock();defer mu.Unlock()
  if err:=c.SetWriteDeadline(time.Now().Add(3*time.Second));err!=nil{return err}
  return json.NewEncoder(c).Encode(r)
 }
 done:=make(chan struct{})
 go func(){defer close(done);for range notices{if write(reply{Changed:true})!=nil{c.Close();return}}}()
 // Disconnect closes the notice stream. Close socket before waiting on its writer.
 defer func(){c.Close();h.Disconnect(id);<-done}()
 rd:=bufio.NewReaderSize(c,frameLimit)
 var last uint64;var window time.Time;calls:=0
 for {
  if c.SetReadDeadline(time.Now().Add(45*time.Second))!=nil{return}
  var q request;if readFrame(rd,&q)!=nil||q.ID<=last{return};last=q.ID
  if time.Since(window)>=time.Second{window=time.Now();calls=0};calls++
  if calls>30{return}
  raw,err:=json.Marshal(q.Data);if err!=nil{return}
  data,err:=h.RPC(id,q.Method,raw)
  r:=reply{ID:q.ID,Error:err!=nil,Result:data};if write(r)!=nil{return}
 }
}
func serve(capacity int)error{
 h,err:=session.New(capacity);if err!=nil{return err}
 l,err:=net.Listen("tcp4",address);if err!=nil{return err};defer l.Close()
 slots:=make(chan struct{},capacity)
 fmt.Printf("TCP_LAB_READY capacity=%d\n",capacity)
 for{c,err:=l.Accept();if err!=nil{return err};select{case slots<-struct{}{}:go func(){defer func(){<-slots}();serveOne(c,h)}();default:c.Close()}}
}

type peer struct{c net.Conn; rd *bufio.Reader; seq uint64; hints uint64}
func dial()(*peer,error){c,e:=net.DialTimeout("tcp4",address,5*time.Second);if e!=nil{return nil,e};return &peer{c:c,rd:bufio.NewReaderSize(c,frameLimit)},nil}
var errDenied=errors.New("server denied RPC")
func(p *peer)call(method string,q session.Request)(session.Result,error){
 p.seq++;var out session.Result
 if e:=p.c.SetDeadline(time.Now().Add(5*time.Second));e!=nil{return out,e}
 if e:=json.NewEncoder(p.c).Encode(request{p.seq,method,q});e!=nil{return out,e}
 for{var r reply;if e:=readFrame(p.rd,&r);e!=nil{return out,e};if r.Changed&&r.ID==0{p.hints++;continue};if r.ID!=p.seq{return out,errors.New("reply mismatch")};if r.Error{return out,errDenied};return out,json.Unmarshal(r.Result,&out)}
}
func payload(n int)string{r:=make([]rune,40);for i:=range r{r[i]=rune(0x3042+n%64);n/=64};return string(r)}
func parallel(n,workers int,fn func(int)error)error{
 var next atomic.Int64;var wg sync.WaitGroup;var once sync.Once;var first error;var failed atomic.Bool
 for j:=0;j<workers;j++{wg.Add(1);go func(){defer wg.Done();for !failed.Load(){i:=int(next.Add(1)-1);if i>=n{return};if e:=fn(i);e!=nil{once.Do(func(){first=fmt.Errorf("index %d: %w",i,e);failed.Store(true)});return}}}()};wg.Wait();return first
}
func load(users,rounds int)error{
 peers:=make([]*peer,users);defer func(){for _,p:=range peers{if p!=nil{p.c.Close()}}}()
 began:=time.Now()
 if e:=parallel(users,64,func(i int)error{p,e:=dial();if e==nil{peers[i]=p};return e});e!=nil{return e}
 scopes:=make([]string,users/2);seen:=map[string]bool{}
 for i:=range scopes{a,b:=peers[2*i],peers[2*i+1];old,e:=a.call("join",session.Request{});if e!=nil{return e};r,e:=b.call("join",session.Request{});if e!=nil{return e};fresh,e:=a.call("status",session.Request{});if e!=nil{return e};s:=r.State.Scope;if old.State.Phase!="waiting"||r.State.Phase!="matched"||fresh.State.Scope!=s||s==old.State.Scope||s==""||seen[s]{return errors.New("pairing")};seen[s]=true;scopes[i]=s}
 // A wrong-room read must fail; a sync may return only the caller's own scope.
 if _,e:=peers[0].call("read",session.Request{Scope:scopes[1]});!errors.Is(e,errDenied){return fmt.Errorf("cross-room read: %v",e)}
 r,e:=peers[0].call("sync",session.Request{Scope:scopes[1],After:999});if e!=nil||r.State.Scope!=scopes[0]||!r.Reset||len(r.Messages)!=0{return errors.New("cross-room sync")}
 fmt.Printf("TCP_ADMITTED users=%d rooms=%d elapsed=%s\n",users,len(scopes),time.Since(began))
 start:=time.Now();var sends,reads,acks atomic.Int64
 for t:=0;t<rounds;t++{
  planned:=start.Add(time.Duration(t)*10*time.Second);time.Sleep(time.Until(planned));roundStart:=time.Now()
  e:=parallel(len(scopes),128,func(i int)error{
   ps:=[2]*peer{peers[2*i],peers[2*i+1]};scope:=scopes[i];texts:=[2]string{payload(t*users+2*i),payload(t*users+2*i+1)}
   for j,p:=range ps{if _,e:=p.call("send",session.Request{Scope:scope,Text:texts[j]});e!=nil{return e};sends.Add(1)}
   for j,p:=range ps{r,e:=p.call("sync",session.Request{Scope:scope,After:uint64(t*2)});if e!=nil{return e};if r.State.Scope!=scope||r.Reset||r.Through!=uint64(t*2+2)||len(r.Messages)!=2{return errors.New("delta")};for k,m:=range r.Messages{if m.Seq!=uint64(t*2+k+1)||m.Mine!=(j==k)||m.Text!=texts[k]{return errors.New("message")}};reads.Add(1);if _,e=p.call("ack",session.Request{Scope:scope,Through:r.Through});e!=nil{return e};acks.Add(1)};return nil
  });if e!=nil{return e};if time.Now().After(planned.Add(10*time.Second)){return errors.New("missed round deadline")};fmt.Printf("TCP_ROUND %d sends=%d elapsed=%s\n",t+1,sends.Load(),time.Since(roundStart))
 }
 time.Sleep(time.Until(start.Add(time.Duration(rounds)*10*time.Second)))
 if e:=parallel(len(scopes),128,func(i int)error{a,b:=peers[2*i],peers[2*i+1];q:=session.Request{Scope:scopes[i]};if _,e:=a.call("leave",q);e!=nil{return e};r,e:=b.call("sync",q);if e!=nil||r.State.Phase!="idle"||len(r.Messages)!=0||r.Through!=0{return errors.New("leave")};if _,e=b.call("read",q);!errors.Is(e,errDenied){return errors.New("stale scope")};return nil});e!=nil{return e}
 expected:=int64(users*rounds);if sends.Load()!=expected||reads.Load()!=expected||acks.Load()!=expected{return errors.New("accounting")}
 var hints uint64;for _,p:=range peers{hints+=p.hints}
 fmt.Printf("TCP_LAB_PASS users=%d rooms=%d sends=%d syncs=%d acks=%d hints_seen=%d elapsed=%s\n",users,len(scopes),sends.Load(),reads.Load(),acks.Load(),hints,time.Since(began));return nil
}
func main(){
 mode:=flag.String("mode","serve","serve or load");users:=flag.Int("users",256,"even 4..10000");rounds:=flag.Int("rounds",6,"1..1080 ten-second rounds");flag.Parse();if *users<4||*users>10000||*users%2!=0||*rounds<1||*rounds>1080{log.Fatal("invalid workload")}
 var e error;switch *mode{case "serve":e=serve(*users);case "load":e=load(*users,*rounds);default:e=errors.New("invalid mode")};if e!=nil{fmt.Fprintln(os.Stderr,e);os.Exit(1)}
}
