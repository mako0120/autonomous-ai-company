package main

import "testing"

func TestCapacity(t *testing.T) {
 for _,tc:=range []struct{raw string;want int}{{"",256},{"4",4},{"256",256},{"1000",1000},{"5000",5000},{"0",0},{"3",0},{"257",0},{"5002",0},{"100000",0},{"-4",0},{" 4",0},{"+4",0},{"4.0",0},{"04",0},{"abc",0}} {
  n,e:=parseCapacity(tc.raw);if n!=tc.want||(e!=nil)!=(tc.want==0){t.Fatalf("%q => %d, %v",tc.raw,n,e)}
 }
}
