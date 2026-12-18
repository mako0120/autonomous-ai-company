package routing
import("context";"errors";"net/http";"net/http/httptest";"testing")
func TestAdminClientPairAndLeave(t *testing.T){
 d:=New();s:=httptest.NewServer(&Coordinator{Relay:&Relay{Directory:d,GatewayKeys:map[string]string{"a":"keya","b":"keyb"}},AdminKey:"admin"});defer s.Close()
 c:=AdminClient{BaseURL:s.URL,Key:"admin"};a:=Endpoint{Session:"a1",Gateway:"a"};b:=Endpoint{Session:"b1",Gateway:"b"}
 epoch,err:=c.Pair(context.Background(),a,b);if err!=nil||epoch==0{t.Fatal(epoch,err)}
 if err:=c.Leave(context.Background(),a,epoch);err!=nil{t.Fatal(err)}
 if d.ActivePairs()!=0{t.Fatal("pair leaked")}
 if err:=c.Leave(context.Background(),a,epoch);!errors.Is(err,ErrRelayResponse){t.Fatal(err)}
}
func TestAdminClientRedirectDoesNotLeakKey(t *testing.T){
 leaked:=false
 target:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){leaked=r.Header.Get("X-Coordinator-Key")!="";w.WriteHeader(200)}));defer target.Close()
 redirect:=httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){http.Redirect(w,r,target.URL,http.StatusTemporaryRedirect)}));defer redirect.Close()
 c:=AdminClient{BaseURL:redirect.URL,Key:"private"}
 _,err:=c.Pair(context.Background(),Endpoint{"a","x"},Endpoint{"b","y"})
 if err==nil||leaked{t.Fatal("redirect followed or key leaked",err)}
}
func TestAdminClientRejectsPlaintextRemote(t *testing.T){
 c:=AdminClient{BaseURL:"http://example.com",Key:"admin"}
 _,err:=c.Pair(context.Background(),Endpoint{"a","x"},Endpoint{"b","y"})
 if !errors.Is(err,ErrInvalid){t.Fatal(err)}
}
