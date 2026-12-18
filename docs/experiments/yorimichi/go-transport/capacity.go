package main

import (
 "fmt"
 "strconv"
)

// Explicit local-only admission range; this does not prove socket capacity.
func parseCapacity(raw string) (int,error) {
 if raw=="" {return 256,nil}
 n,err:=strconv.Atoi(raw)
 if err!=nil||strconv.Itoa(n)!=raw||n<4||n>5000||n%2!=0 {return 0,fmt.Errorf("YORIMICHI_CAPACITY must be an even integer from 4 to 5000")}
 return n,nil
}
