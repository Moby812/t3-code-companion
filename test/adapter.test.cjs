const test=require('node:test');const assert=require('node:assert/strict');const {localEndpoint}=require('../dist-electron/main/t3-mcp-adapter.js');
test('accepts only the loopback MCP path',()=>{
 assert.equal(localEndpoint('http://localhost:3773/mcp').href,'http://localhost:3773/mcp');
 assert.equal(localEndpoint('http://127.0.0.1:3773/mcp').port,'3773');
 assert.equal(localEndpoint('http://[::1]:3773/mcp').hostname,'[::1]');
 for(const bad of ['http://localhost:3773/else','http://localhost.example.com/mcp','http://192.168.1.1:3773/mcp','file:///mcp','http://user@localhost:3773/mcp','http://localhost:3773/mcp?token=x','http://localhost:3773/mcp#x'])assert.throws(()=>localEndpoint(bad));
});