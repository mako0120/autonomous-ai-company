package routing

import (
 "bytes"
 "encoding/json"
 "net/http"
 "net/http/httptest"
 "testing"
)
func TestRelayCrossGatewayNetwork(t *testing.T) {
 d:=New();a:=Endpoint{"alice","gw-a"};b:=Endpoint{"bob","gw-b"}
 epoch,err:=d.Pair(a,b);if err!=nil{t.Fatal(err)}
 srv:=httptest.NewServer(&Relay{Directory:d,GatewayKeys:map[string]string{"gw-a":"a-secret","gw-b":"b-secret"}});defer srv.Close()
 call:=func(path,gateway,key string,body any)*http.Response{
  t.Helper();raw,_:=json.Marshal(body)
  req,err:=http.NewRequest(http.MethodPost,srv.URL+path,bytes.NewReader(raw));if err!=nil{t.Fatal(err)}
  req.Header.Set("X-Gateway-ID",gateway);req.Header.Set("X-Gateway-Key",key)
  res,err:=srv.Client().Do(req);if err!=nil{t.Fatal(err)};return res
 }
 res:=call("/internal/send","gw-a","a-secret",relayRequest{Session:"alice",Epoch:epoch,Text:"hello"})
 if res.StatusCode!=204{t.Fatal(res.Status)};res.Body.Close()
 res=call("/internal/drain","gw-a","a-secret",relayRequest{Session:"bob",Epoch:epoch})
 if res.StatusCode!=409{t.Fatal("cross gateway drain",res.Status)};res.Body.Close()
 res=call("/internal/drain","gw-b","wrong",relayRequest{Session:"bob",Epoch:epoch})
 if res.StatusCode!=401{t.Fatal("bad auth",res.Status)};res.Body.Close()
 res=call("/internal/drain","gw-b","b-secret",relayRequest{Session:"bob",Epoch:epoch})
 if res.StatusCode!=200{t.Fatal(res.Status)}
 var got []Delivery
 if err:=json.NewDecoder(res.Body).Decode(&got);err!=nil{t.Fatal(err)}
 res.Body.Close()
 if len(got)!=1||got[0].Text!="hello"{t.Fatal(got)}
 if err:=d.Leave(a,epoch);err!=nil{t.Fatal(err)}
 res=call("/internal/send","gw-a","a-secret",relayRequest{Session:"alice",Epoch:epoch,Text:"stale"})
 if res.StatusCode!=409{t.Fatal(res.Status)};res.Body.Close()
}
