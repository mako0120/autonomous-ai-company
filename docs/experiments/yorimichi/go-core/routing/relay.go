package routing

import (
 "crypto/subtle"
 "encoding/json"
 "io"
 "net/http"
)

// Relay exposes authenticated gateway-to-coordinator operations.
// Deploy only on private networks behind TLS and per-gateway secret management.
type Relay struct {
 Directory *Directory
 GatewayKeys map[string]string
}
type relayRequest struct {
 Session string `json:"session"`
 Epoch uint64 `json:"epoch"`
 Text string `json:"text,omitempty"`
}
func (r *Relay) ServeHTTP(w http.ResponseWriter, req *http.Request) {
 w.Header().Set("Cache-Control","no-store")
 w.Header().Set("Content-Type","application/json")
 if req.Method!=http.MethodPost||(req.URL.Path!="/internal/send"&&req.URL.Path!="/internal/drain") {
  http.Error(w,"not found",http.StatusNotFound);return
 }
 gateway:=req.Header.Get("X-Gateway-ID")
 expected,ok:=r.GatewayKeys[gateway]
 supplied:=req.Header.Get("X-Gateway-Key")
 if !ok||expected==""||len(supplied)!=len(expected)||subtle.ConstantTimeCompare([]byte(supplied),[]byte(expected))!=1 {
  http.Error(w,"unauthorized",http.StatusUnauthorized);return
 }
 req.Body=http.MaxBytesReader(w,req.Body,1024)
 defer req.Body.Close()
 dec:=json.NewDecoder(req.Body)
 dec.DisallowUnknownFields()
 var payload relayRequest
 if err:=dec.Decode(&payload);err!=nil{http.Error(w,"invalid request",http.StatusBadRequest);return}
 var extra any
 if err:=dec.Decode(&extra);err!=io.EOF{http.Error(w,"invalid request",http.StatusBadRequest);return}
 source:=Endpoint{Session:payload.Session,Gateway:gateway}
 if req.URL.Path=="/internal/send" {
  if err:=r.Directory.Send(source,payload.Epoch,payload.Text);err!=nil{http.Error(w,"rejected",http.StatusConflict);return}
  w.WriteHeader(http.StatusNoContent);return
 }
 messages,err:=r.Directory.Drain(source,payload.Epoch)
 if err!=nil{http.Error(w,"rejected",http.StatusConflict);return}
 _=json.NewEncoder(w).Encode(messages)
}
