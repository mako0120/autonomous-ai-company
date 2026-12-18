package routing
import("bytes";"encoding/json";"net/http";"net/http/httptest";"testing")
func TestCoordinatorHTTPPairSendDrainLeave(t *testing.T){
 d:=New();s:=httptest.NewServer(&Coordinator{Relay:&Relay{Directory:d,GatewayKeys:map[string]string{"a":"ka","b":"kb"}},AdminKey:"admin"});defer s.Close()
 call:=func(path,header,key string,body any)*http.Response{t.Helper();raw,_:=json.Marshal(body);req,_:=http.NewRequest("POST",s.URL+path,bytes.NewReader(raw));req.Header.Set(header,key);if header=="X-Gateway-Key"{if path=="/internal/send"{req.Header.Set("X-Gateway-ID","a")}else{req.Header.Set("X-Gateway-ID","b")}};res,err:=s.Client().Do(req);if err!=nil{t.Fatal(err)};return res}
 a:=Endpoint{Session:"alice",Gateway:"a"};b:=Endpoint{Session:"bob",Gateway:"b"}
 res:=call("/internal/pair","X-Coordinator-Key","wrong",pairRequest{a,b});if res.StatusCode!=401{t.Fatal(res.Status)};res.Body.Close()
 res=call("/internal/pair","X-Coordinator-Key","admin",pairRequest{a,b});if res.StatusCode!=200{t.Fatal(res.Status)}
 var reply struct{Epoch uint64 `json:"epoch"`};if err:=json.NewDecoder(res.Body).Decode(&reply);err!=nil{t.Fatal(err)};res.Body.Close()
 if reply.Epoch==0{t.Fatal("missing epoch")}
 res=call("/internal/send","X-Gateway-Key","ka",relayRequest{Session:"alice",Epoch:reply.Epoch,Text:"hello"});if res.StatusCode!=204{t.Fatal(res.Status)};res.Body.Close()
 res=call("/internal/drain","X-Gateway-Key","kb",relayRequest{Session:"bob",Epoch:reply.Epoch});if res.StatusCode!=200{t.Fatal(res.Status)};var msgs []Delivery;if err:=json.NewDecoder(res.Body).Decode(&msgs);err!=nil{t.Fatal(err)};res.Body.Close();if len(msgs)!=1||msgs[0].Text!="hello"{t.Fatal(msgs)}
 res=call("/internal/leave","X-Coordinator-Key","admin",leaveRequest{a,reply.Epoch});if res.StatusCode!=204{t.Fatal(res.Status)};res.Body.Close()
 res=call("/internal/send","X-Gateway-Key","ka",relayRequest{Session:"alice",Epoch:reply.Epoch,Text:"stale"});if res.StatusCode!=409{t.Fatal(res.Status)};res.Body.Close()
}
