// MCP gives a thread reference, not a desktop URL. Rebuild only the native
// navigation route; never copy title, prompt, or other parameters.
export function nativeThreadLink(raw:unknown,expectedThread?:string):string|undefined{
 if(typeof raw!=="string"||raw.length>4096||/[\x00-\x20\x7f]/.test(raw))return;
 const match=/^(?:t3-thread:\/\/v2|https:\/\/app\.t3\.codes\/threads)\/([a-z0-9_-]{1,256})\/((?:[a-z0-9_:-]|%3a){1,256})\/?(?:[?#].*)?$/i.exec(raw);
 if(!match)return;
 // Linked thread IDs include colon-separated components. No other escapes are allowed.
 const thread=decodeURIComponent(match[2]);
 if(!/^[a-z0-9][a-z0-9_:-]*$/i.test(thread)||(expectedThread!==undefined&&thread!==expectedThread))return;
 return "t3code://threads/"+match[1]+"/"+encodeURIComponent(thread);
}
