import {createHash} from "node:crypto";
import {mkdir,copyFile,readFile,stat,chmod,rm} from "node:fs/promises";
import path from "node:path";
export class BuildCache {
 #root;#maxBytes;
 constructor({root,maxBytes=1024*1024*1024}={}){if(typeof root!=="string"||!path.isAbsolute(root)||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw new Error("CACHE_CONFIG_INVALID");this.#root=root;this.#maxBytes=maxBytes;}
 key({repository,command,inputs,toolchain}={}){return createHash("sha256").update(JSON.stringify({repository,command,inputs,toolchain})).digest("hex");}
 async put({key,sourcePath,trustLevel="trusted"}={}){if(!/^[a-f0-9]{64}$/.test(key??"")||trustLevel!=="trusted")throw new Error("CACHE_WRITE_DENIED");const info=await stat(sourcePath);if(!info.isFile()||info.size>this.#maxBytes)throw new Error("CACHE_SIZE_INVALID");const destination=path.join(this.#root,key);await mkdir(this.#root,{recursive:true,mode:0o700});await copyFile(sourcePath,destination);await chmod(destination,0o600);const bytes=await readFile(destination);return Object.freeze({key,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")});}
 async get(key,{trustLevel="trusted"}={}){if(!/^[a-f0-9]{64}$/.test(key??"")||trustLevel!=="trusted")return null;const file=path.join(this.#root,key);try{const bytes=await readFile(file);return Object.freeze({path:file,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")});}catch(e){if(e.code==="ENOENT")return null;throw e;}}
 async remove(key){if(!/^[a-f0-9]{64}$/.test(key??""))throw new Error("CACHE_KEY_INVALID");await rm(path.join(this.#root,key),{force:true});}
}
