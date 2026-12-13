// Included only in the standalone example on unconfigured preview builds.
(async () => {
  const id = name => document.getElementById(name);
  const form = id('profile-form');
  const status = id('editor-status');
  id('member-loading').hidden=true;
  id('member-welcome').hidden=true;
  document.querySelector('.member-access').hidden=false;
  id('status').textContent='Demo · Local only';
  const demo = {username:'solstice',badges:['og-beta','supporter','creator'],draft:{
    name:'Solstice',avatar:'local-art',showComments:false,
    extras:{preset:'after-dark',featured:{enabled:true,title:'Night signals',description:'A collection of late-night mixes.',url:'https://vrtx.party/'}}
  }};
  const artwork = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320">
    <defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#2b134a"/><stop offset=".63" stop-color="#e295b9"/><stop offset="1" stop-color="#ffcb91"/></linearGradient></defs>
    <rect width="320" height="320" fill="url(#a)"/><circle cx="171" cy="132" r="65" fill="#ffedce"/>
    <path fill="#895280" d="M0 156L59 119 112 167 198 191 260 127 320 173V320H0"/>
    <path fill="#472655" d="M0 130L91 196 166 218 244 163 308 145 320 161V320H0"/>
    <path fill="#1d152f" d="M0 176L91 219 167 233 320 176V320H0"/>
    <path fill="#100e1e" d="M0 203L128 262 320 212V320H0"/>
    <path stroke="#382144" fill="none" stroke-width="3" d="M130 89q11-3 15 4 6-11 16-10m8 30q9-3 13 3 3-8 11-9"/>
  </svg>`;
  const client = {
    storage:{from:()=>({download:async()=>({data:new Blob([artwork],{type:'image/svg+xml'})})})},
    rpc: async name => ({data:({
      dimension_my_locked_cosmetics:[],
      dimension_my_socials:{github:'https://github.com/DimensionFPS',youtube:'https://www.youtube.com/@solstice'},
      vortex_achievements:{pins:[],locked:[],items:[]}
    })[name]})
  };
  const explain = event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    status.textContent='Demo only. Open the live editor to save or publish your own profile.';
  };
  form.addEventListener('submit',explain,true);
  form.addEventListener('click',event=>{
    if(event.target.closest('#social-connections button,#profile-preview-create,#profile-preview-revoke,#profile-stats-refresh,#unpublish-profile')) explain(event);
  },true);
  id('cursor-file').disabled=true;
  await window.dimensionEditor.open(client,false,{data:demo});
})();
