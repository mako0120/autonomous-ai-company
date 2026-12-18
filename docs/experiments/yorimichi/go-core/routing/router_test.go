package routing
import("errors";"sync";"testing")
func TestCrossGatewayFencing(t *testing.T){
 d:=New();a:=Endpoint{"a","gw1"};b:=Endpoint{"b","gw2"}
 epoch,err:=d.Pair(a,b);if err!=nil{t.Fatal(err)}
 peer,err:=d.Resolve(a,epoch);if err!=nil||peer!=b{t.Fatalf("%+v %v",peer,err)}
 if _,err:=d.Resolve(a,epoch+1);!errors.Is(err,ErrStale){t.Fatal(err)}
 if _,err:=d.Pair(a,Endpoint{"c","gw3"});!errors.Is(err,ErrBusy){t.Fatal(err)}
 if err:=d.Leave(a,epoch);err!=nil{t.Fatal(err)}
 next,err:=d.Pair(a,b);if err!=nil||next<=epoch{t.Fatal(next,err)}
 if err:=d.Leave(a,epoch);!errors.Is(err,ErrStale){t.Fatal(err)}
 if peer,err:=d.Resolve(b,next);err!=nil||peer!=a{t.Fatal(peer,err)}
}
func TestRejectInvalidAndForgedGateway(t *testing.T){
 d:=New();a:=Endpoint{"a","gw1"};b:=Endpoint{"b","gw2"}
 if _,err:=d.Pair(a,Endpoint{"a","gw2"});!errors.Is(err,ErrInvalid){t.Fatal(err)}
 e,err:=d.Pair(a,b);if err!=nil{t.Fatal(err)}
 if _,err:=d.Resolve(Endpoint{"a","forged"},e);!errors.Is(err,ErrStale){t.Fatal(err)}
 if err:=d.Leave(Endpoint{"a","forged"},e);!errors.Is(err,ErrStale){t.Fatal(err)}
}
func TestConcurrentPairSingleWinner(t *testing.T){
 d:=New();a:=Endpoint{"a","gw1"};var wg sync.WaitGroup;var mu sync.Mutex;success:=0
 for i:=0;i<100;i++{wg.Add(1);go func(i int){defer wg.Done();b:=Endpoint{Session:string(rune(1000+i)),Gateway:"gw2"};if _,err:=d.Pair(a,b);err==nil{mu.Lock();success++;mu.Unlock()}}(i)}
 wg.Wait();if success!=1||d.ActivePairs()!=1{t.Fatal(success,d.ActivePairs())}
}
