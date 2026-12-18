package routing
import("context";"errors";"net/http";"net/http/httptest";"testing")
func TestRelayClientNetwork(t *testing.T){
 d:=New();a:=Endpoint{"a","gw1"};b:=Endpoint{"b","gw2"};epoch,_:=d.Pair(a,b)
 server:=httptest.NewServer(&Relay{Directory:d,GatewayKeys:map[string]string{"gw1":"k1","gw2":"k2"}});defer server.Close()
 alice:=RelayClient{BaseURL:server.URL,Gateway:"gw1",Key:"k1"};bob:=RelayClient{BaseURL:server.URL,Gateway:"gw2",Key:"k2"}
 if err:=alice.Send(context.Background(),"a",epoch,"hello");err!=nil{t.Fatal(err)}
 msgs,err:=bob.Drain(context.Background(),"b",epoch);if err!=nil||len(msgs)!=1||msgs[0].Text!="hello"{t.Fatal(msgs,err)}
 if err:=bob.Send(context.Background(),"a",epoch,"forged");!errors.Is(err,ErrRelayResponse){t.Fatal(err)}
}
func TestRelayClientRefusesPlaintextRemote(t *testing.T){
 for _,u:=range []string{"http://example.com","http://192.0.2.1:80","https://user:pass@example.com","http://localhost/path"}{
  c:=RelayClient{BaseURL:u,Gateway:"gw",Key:"key"};if _,err:=c.endpoint("/internal/send");!errors.Is(err,ErrInvalid){t.Fatal(u,err)}
 }
}
func TestRelayClientBoundsResponse(t *testing.T){
 server:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){w.Write(make([]byte,9000))}));defer server.Close()
 c:=RelayClient{BaseURL:server.URL,Gateway:"gw",Key:"key"};_,err:=c.Drain(context.Background(),"s",1);if !errors.Is(err,ErrRelayResponse){t.Fatal(err)}
}
