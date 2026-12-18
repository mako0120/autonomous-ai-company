package main

import (
 "fmt"
 "strconv"
)

// parseReserve defaults to zero to preserve existing local test behavior.
// A reserve must leave at least two available connection slots.
func parseReserve(raw string,capacity int)(int,error){
 if capacity<4||capacity%2!=0{return 0,fmt.Errorf("invalid capacity")}
 if raw=="" {return 0,nil}
 n,err:=strconv.Atoi(raw)
 if err!=nil||strconv.Itoa(n)!=raw||n<0||n>capacity-2{return 0,fmt.Errorf("YORIMICHI_RESERVE must be a canonical nonnegative integer leaving at least 2 slots")}
 return n,nil
}
