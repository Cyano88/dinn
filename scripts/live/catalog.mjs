export function channelName(input) {
  const name = input.trim().replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9_]{1,25}$/.test(name)) throw Error('Enter a Twitch username, without a link.');
  return name;
}
export function playerUrl(channel, host) {
  const url = new URL('https://player.twitch.tv/');
  url.search = new URLSearchParams({channel:channelName(channel),parent:host,autoplay:'false',muted:'true'});
  return url.href;
}

export const shows = [
  ['Dating & reality','Match Night','NFLXc','Two strangers, three questions. Choose the icebreaker for their first date.','A perfect Sunday?', 'Your biggest green flag?'],
  ['Gaming','Final Round','NVDAc','Two players go head to head. Pick the rule for the deciding round.','No upgrades','One life each'],
  ['Tech','Unboxed','AAPLc','Put two phones to the test. Which feature should the host try first?','Night camera','Battery life'],
  ['AI','Prompt Battle','GOOGLc','Two builders get one prompt and ten minutes. Pick the challenge.','Build a game','Design a city'],
  ['Sports','Extra Time','AMZNc','Join the post-match debate. Which moment deserves a closer look?','The late goal','The penalty call'],
  ['Automotive','Road Test','TSLAc','Follow an electric road trip. Choose the next driving test.','City traffic','Highway range']
].map(([category,title,stock,description,a,b],id)=>({id,category,title,stock,description,choices:[a,b]}));

export function selectShows(category,query) {
  const term=query.trim().toLowerCase();
  return shows.filter(s=>(category==='All'||s.category===category)&&
    [s.title,s.category,s.stock].some(v=>v.toLowerCase().includes(term)));
}
