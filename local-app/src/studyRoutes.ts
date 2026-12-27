export const sections = {
  n2: {title:"N2 阅读", tabs:{n2:"精读", mock:"考试"}},
  library: {title:"知识库", tabs:{library:"词典", network:"关联图"}},
  notes: {title:"笔记", tabs:{notes:"全部笔记", cards:"收藏卡片"}},
  review: {title:"复习", tabs:{review:"今日复习", reading:"AI 阅读", mastery:"掌握度"}},
} as const
export type Section = keyof typeof sections
export type StudyPage = { [K in Section]: keyof typeof sections[K]["tabs"] }[Section]
export function sectionOf(view:string):Section|undefined {
  return (Object.keys(sections) as Section[]).find(k=>Object.hasOwn(sections[k].tabs,view))
}
export function sharedPage(view:string){
  const section=sectionOf(view)
  return !!section && section!=="n2"
}

