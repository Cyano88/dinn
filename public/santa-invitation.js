export function santaParcel(){
 const art=document.createElement('div');
 art.className='santa-entry-art';
 art.setAttribute('aria-hidden','true');
 const box=document.createElement('div');
 box.className='gift-parcel';
 for(const name of ['gift-lid','gift-ribbon']){
  const piece=document.createElement('i');piece.className=name;box.append(piece);
 }
 art.append(box);
 return art;
}

const companies=[['Apple','AAPLc'],['Tesla','TSLAc'],['NVIDIA','NVDAc'],['Google','GOOGLc']];
export function renderSantaInvitation(host,message,choose){
 const match=/^Santa Drop ([1-9]\d*) gives you one chance at a stock gift\. Pick Apple, Tesla, NVIDIA or Google to research\. A completed report counts even if the evidence says to wait\.$/.exec(message);
 const make=(tag,text,cls)=>{const el=document.createElement(tag);if(cls)el.className=cls;el.textContent=text;return el;};
 if(message==='No gift this time. Your research is saved. Look for the green dot beside your profile when the next drop opens.'){
  const box=make('details','','santa-invitation santa-result');
  const trigger=make('summary','','santa-invitation-head');
  const heading=make('div','','santa-invitation-heading');
  heading.append(make('h2','Your Santa draw'),make('p','Tap to reveal your result'));
  trigger.append(heading,santaParcel());
  const result=make('div','','santa-invitation-content');
  result.append(make('h3','No gift this round'),make('p','Your research is saved. Look for the gift icon beside your profile when you have another chance.'));
  box.append(trigger,result);host.replaceChildren(box);
  return true;
 }
 if(!match)return false;
 const card=make('section','','santa-invitation');
 const title='Santa Drop '+match[1];
 card.setAttribute('aria-label',title);
 const head=make('div','','santa-invitation-head');
 const text=make('div','','santa-invitation-heading');
 text.append(make('h2',title),make('p','Research one stock for a chance to unwrap a stock gift.'));
 head.append(text,santaParcel());
 const content=make('div','','santa-invitation-content');
 content.append(make('h3','Which stock are you curious about?'));
 const choices=make('div','','santa-stock-choices');
 for(const [company,ticker] of companies){
  const option=make(choose?'button':'span','','santa-stock-choice');
  option.append(make('strong',company),make('small',ticker));
  if(choose){
   option.type='button';option.setAttribute('aria-label','Research '+company);
   option.onclick=()=>choose('Research '+company);
  }
  choices.append(option);
 }
 content.append(choices,make('p','A completed report counts, even when Dinn recommends waiting.','santa-invitation-note'));
 card.append(head,content);host.replaceChildren(card);
 return true;
}
