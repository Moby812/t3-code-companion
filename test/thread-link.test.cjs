const test=require("node:test");
const assert=require("node:assert/strict");
const {nativeThreadLink}=require("../dist-electron/shared/thread-link");
test("opens only the exact MCP thread via the native T3 route, without carrying a prompt",()=>{
 assert.equal(nativeThreadLink("t3-thread://v2/env-1/abc_2?title=a%20b&prompt=bad#x","abc_2"),"t3code://threads/env-1/abc_2");
 assert.equal(nativeThreadLink("t3-thread://v2/env-1/abc_2","stale"),undefined);
 assert.equal(nativeThreadLink("https://app.t3.codes/threads/env-1/abc_2?prompt=bad","abc_2"),"t3code://threads/env-1/abc_2");
 assert.equal(nativeThreadLink("https://app.t3.codes.bad/threads/env-1/abc_2"),undefined);
 assert.equal(nativeThreadLink("https://app.t3.codes/threads/env-1/linked%3Aother%3Aabc_2","linked:other:abc_2"),"t3code://threads/env-1/linked%3Aother%3Aabc_2");
 assert.equal(nativeThreadLink("https://app.t3.codes/threads/env-1/linked%253Aother"),undefined);
 for(const link of ["https://example.com/v2/env/thread","t3code://new?prompt=x","t3-thread://v2@bad/env/thread","t3-thread://v2/env/../thread","t3-thread://v2/env/thread/extra","t3-thread://v2/env/thread\n","t3-thread://v2/env/%2fthread"])assert.equal(nativeThreadLink(link),undefined,link);
});
