package routing

import (
 "crypto/subtle"
 "encoding/json"
 "io"
 "net/http"
)

// Coordinator provides private operator-controlled pairing and leave operations.
// It remains a single-process reference, not highly available shared state.
type Coordinator struct { Relay *Relay; AdminKey string }
type pairRequest struct { A Endpoint `json:"a"`; B Endpoint `json:"b"` }
type leaveRequest struct { Source Endpoint `json:"source"`; Epoch uint64 `json:"epoch"` }
func (c *Coordinator) ServeHTTP(w http.ResponseWriter,r *http.Request) {
 w.Header().Set("Cache-Control","no-store")
 if r.URL.Path!="/internal/pair"&&r.URL.Path!="/internal/leave" {c.Relay.ServeHTTP(w,r);return}
 if r.Method!=http.MethodPost {http.Error(w,"method not allowed",405);return}
 key:=r.Header.Get("X-Coordinator-Key")
 if c.AdminKey==""||len(key)!=len(c.AdminKey)||subtle.ConstantTimeCompare([]byte(key),[]byte(c.AdminKey))!=1 {http.Error(w,"unauthorized",401);return}
 r.Body=http.MaxBytesReader(w,r.Body,1024);defer r.Body.Close()
 dec:=json.NewDecoder(r.Body);dec.DisallowUnknownFields()
 if r.URL.Path=="/internal/pair" {
  var p pairRequest
  if dec.Decode(&p)!=nil||!onlyOneJSON(dec){http.Error(w,"invalid request",400);return}
  if c.Relay.GatewayKeys[p.A.Gateway]==""||c.Relay.GatewayKeys[p.B.Gateway]=="" {http.Error(w,"unknown gateway",400);return}
  epoch,err:=c.Relay.Directory.Pair(p.A,p.B)
  if err!=nil{http.Error(w,"pair rejected",409);return}
  w.Header().Set("Content-Type","application/json")
  _=json.NewEncoder(w).Encode(struct{Epoch uint64 `json:"epoch"`}{epoch});return
 }
 var p leaveRequest
 if dec.Decode(&p)!=nil||!onlyOneJSON(dec){http.Error(w,"invalid request",400);return}
 if err:=c.Relay.Directory.Leave(p.Source,p.Epoch);err!=nil{http.Error(w,"leave rejected",409);return}
 w.WriteHeader(http.StatusNoContent)
}
func onlyOneJSON(dec *json.Decoder)bool{var extra any;return dec.Decode(&extra)==io.EOF}
