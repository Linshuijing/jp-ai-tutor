import type {Attempt} from '../jlpt/review.mjs'
export function retention(attempts:Attempt[],now:number,days:number):{total:number;dates:number;span:number;rank:number;label:string;recent:string;previous:string}
