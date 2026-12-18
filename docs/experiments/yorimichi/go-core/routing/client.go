package routing

import (
 "bytes"
 "context"
 "encoding/json"
 "errors"
 "fmt"
 "io"
 "net"
 "net/http"
 "net/url"
 "strings"
 "time"
)

var ErrRelayResponse = errors.New("relay response rejected")

// RelayClient is a private gateway-to-coordinator client. It does not retry
// sends: a timeout may mean the coordinator already accepted the message.
type RelayClient struct {
 BaseURL string
 Gateway string
 Key string
 HTTP *http.Client
}

func (c RelayClient) endpoint(path string) (string, error) {
 u,err:=url.Parse(c.BaseURL)
 if err!=nil||u.User!=nil||u.RawQuery!=""||u.Fragment!=""||u.Path!=""||u.Host==""||c.Gateway==""||c.Key=="" {return "",ErrInvalid}
 if u.Scheme!="https" {
  host:=u.Hostname()
  ip:=net.ParseIP(host)
  if u.Scheme!="http" || (host!="localhost" && (ip==nil||!ip.IsLoopback())) {return "",ErrInvalid}
 }
 if strings.ContainsAny(c.Gateway,"\r\n")||strings.ContainsAny(c.Key,"\r\n") {return "",ErrInvalid}
 return strings.TrimRight(c.BaseURL,"/")+path,nil
}
func (c RelayClient) request(ctx context.Context,path string,p relayRequest)([]byte,error){
 endpoint,err:=c.endpoint(path);if err!=nil{return nil,err}
 raw,err:=json.Marshal(p);if err!=nil{return nil,err}
 req,err:=http.NewRequestWithContext(ctx,http.MethodPost,endpoint,bytes.NewReader(raw));if err!=nil{return nil,err}
 req.Header.Set("Content-Type","application/json")
 req.Header.Set("X-Gateway-ID",c.Gateway)
 req.Header.Set("X-Gateway-Key",c.Key)
 client:=c.HTTP
 // Never forward gateway credentials to redirect targets, even on the same host.
 // Copy a supplied client to avoid mutating caller-owned shared state.
 if client==nil{client=&http.Client{}} else {copyClient:=*client;client=&copyClient}
 client.CheckRedirect=func(_ *http.Request,_ []*http.Request)error{return http.ErrUseLastResponse}
 if client.Timeout==0||client.Timeout>5*time.Second{client.Timeout=5*time.Second}
 resp,err:=client.Do(req);if err!=nil{return nil,err}
 defer resp.Body.Close()
 if (path=="/internal/send"&&resp.StatusCode!=http.StatusNoContent)||(path=="/internal/drain"&&resp.StatusCode!=http.StatusOK){return nil,fmt.Errorf("%w: status %d",ErrRelayResponse,resp.StatusCode)}
 data,err:=io.ReadAll(io.LimitReader(resp.Body,8193));if err!=nil{return nil,err}
 if len(data)>8192{return nil,ErrRelayResponse}
 return data,nil
}
func (c RelayClient) Send(ctx context.Context,session string,epoch uint64,text string)error{
 _,err:=c.request(ctx,"/internal/send",relayRequest{Session:session,Epoch:epoch,Text:text})
 return err
}
func (c RelayClient) Drain(ctx context.Context,session string,epoch uint64)([]Delivery,error){
 raw,err:=c.request(ctx,"/internal/drain",relayRequest{Session:session,Epoch:epoch});if err!=nil{return nil,err}
 var out []Delivery
 if err:=json.Unmarshal(raw,&out);err!=nil{return nil,ErrRelayResponse}
 if len(out)>32{return nil,ErrRelayResponse}
 return out,nil
}
