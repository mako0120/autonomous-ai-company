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

// AdminClient is for a trusted local operator, never a public chat client.
// Pair and Leave are not retried: a timeout can mean the operation committed.
type AdminClient struct { BaseURL string; Key string; HTTP *http.Client }

func (c AdminClient) request(ctx context.Context,path string,p any)([]byte,error){
 u,err:=url.Parse(c.BaseURL)
 if err!=nil||u.Host==""||u.User!=nil||u.Path!=""||u.RawQuery!=""||u.Fragment!=""||c.Key==""||strings.ContainsAny(c.Key,"\r\n"){return nil,ErrInvalid}
 if u.Scheme!="https"{
  ip:=net.ParseIP(u.Hostname())
  if u.Scheme!="http"||(u.Hostname()!="localhost"&&(ip==nil||!ip.IsLoopback())){return nil,ErrInvalid}
 }
 raw,err:=json.Marshal(p);if err!=nil{return nil,err}
 req,err:=http.NewRequestWithContext(ctx,http.MethodPost,strings.TrimRight(c.BaseURL,"/")+path,bytes.NewReader(raw));if err!=nil{return nil,err}
 req.Header.Set("Content-Type","application/json");req.Header.Set("X-Coordinator-Key",c.Key)
 client:=c.HTTP
 if client==nil{client=&http.Client{}}else{copyClient:=*client;client=&copyClient}
 client.CheckRedirect=func(_ *http.Request,_ []*http.Request)error{return http.ErrUseLastResponse}
 if client.Timeout==0||client.Timeout>5*time.Second{client.Timeout=5*time.Second}
 res,err:=client.Do(req);if err!=nil{return nil,err};defer res.Body.Close()
 expected:=http.StatusOK;if path=="/internal/leave"{expected=http.StatusNoContent}
 if res.StatusCode!=expected{return nil,fmt.Errorf("%w: status %d",ErrRelayResponse,res.StatusCode)}
 data,err:=io.ReadAll(io.LimitReader(res.Body,1025));if err!=nil{return nil,err}
 if len(data)>1024{return nil,ErrRelayResponse}
 return data,nil
}
func (c AdminClient) Pair(ctx context.Context,a,b Endpoint)(uint64,error){
 if !valid(a)||!valid(b)||a.Session==b.Session{return 0,ErrInvalid}
 raw,err:=c.request(ctx,"/internal/pair",pairRequest{A:a,B:b});if err!=nil{return 0,err}
 var response struct{Epoch uint64 `json:"epoch"`}
 if err:=json.Unmarshal(raw,&response);err!=nil||response.Epoch==0{return 0,errors.Join(ErrRelayResponse,err)}
 return response.Epoch,nil
}
func (c AdminClient) Leave(ctx context.Context,source Endpoint,epoch uint64)error{
 if !valid(source)||epoch==0{return ErrInvalid}
 _,err:=c.request(ctx,"/internal/leave",leaveRequest{Source:source,Epoch:epoch})
 return err
}
