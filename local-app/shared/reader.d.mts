export interface Span {text:string;start:number;end:number}
export interface Entry {text:string;lemma:string;reading:string;meaning:string;pos:string;note:string}
export interface Word extends Span {entry?:Entry}
export interface Chunk extends Span {words:Word[];gloss:string}
export interface Sentence extends Span {index:number;p:number;zh:string;structure:string;chunks:Chunk[];words:Word[];phrases:Word[];parts:Word[]}
export interface Model {sentences:Sentence[];dict:Map<string,Entry>;full:string}
export function compileReader(paragraphs:string[],source:string,terms:string):Model
export function inspectRange(model:Model,start:number,end:number):{sentence:Sentence;word:Word|null;related:Word|null}|null
