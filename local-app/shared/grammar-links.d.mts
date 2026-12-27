import type { Model, Span } from "./reader.mjs";
export interface LinkPart extends Span {role:string}
export interface GrammarLink extends Span {
  gloss?:string;
  id:string; index:number; kind:string; pattern:string; meaning:string;
  rule:string; pitfall:string; parts:LinkPart[];
}
export function compileLinks(model:Model,source:string):GrammarLink[][];
export function readingHighlights(groups:GrammarLink[][]):GrammarLink[][];
export function linksAt(links:GrammarLink[],start:number,end:number):GrammarLink[];
export function linkNote(link:GrammarLink):string;
