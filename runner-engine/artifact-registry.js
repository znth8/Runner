import {createHash,randomUUID} from "node:crypto";
import {mkdir,copyFile,readFile,stat,chmod,rm} from "node:fs/promises";
import path from "node:path";
export class ArtifactRegistry {
 #root;#maxBytes;
 constructor({root,maxBytes=512*1024*1024}={}){if(typeof root!=="string"||!path.isAbsolute(root)||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw new Error("ARTIFACT_REGISTRY_CONFIG_INVALID");this.#root=root;this.#maxBytes=maxBytes;}
 async put({repository,jobId,sourcePath,name}={}){if(!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository??"")||typeof jobId!=="string"||typeof name!=="string"||! /^[A-Za-z0-9_.-]{1,128}$/.test(name))throw new Error("ARTIFACT_METADATA_INVALID");const info=await stat(sourcePath);if(!info.isFile()||info.size>this.#maxBytes)throw new Error("ARTIFACT_SIZE_INVALID");const id=randomUUID(),dir=path.join(this.#root,createHash("sha256").update(repository).digest("hex"),createHash("sha256").update(jobId).digest("hex"));await mkdir(dir,{recursive:true,mode:0o700});const destination=path.join(dir,id+"-"+name);await copyFile(sourcePath,destination);await chmod(destination,0o600);const bytes=await readFile(destination);return Object.freeze({id,repository,jobId,name,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),storagePath:destination,createdAt:new Date().toISOString()});}
 async verify(record){const bytes=await readFile(record.storagePath);return bytes.length===record.bytes&&createHash("sha256").update(bytes).digest("hex")===record.sha256;}
 async remove(record){const root=path.resolve(this.#root),file=path.resolve(record.storagePath);if(!file.startsWith(root+path.sep))throw new Error("ARTIFACT_PATH_ESCAPE");await rm(file,{force:true});return true;}
}
