(function(){
  const byId=id=>document.getElementById(id)
  const input=byId('tulu-text'), preset=byId('tulu-preset'),size=byId('tulu-size')
  const elements=Array.from(document.querySelectorAll('[data-font],[data-glyph-font]'))
  const faces=new Map()
  function update(){
    for(const el of document.querySelectorAll('[data-font]')){
      if(!el.classList.contains('tulu-font-failed')){el.textContent=input.value;el.style.fontSize=size.value+'px'}
    }
    const image=byId('tulu-render'); if(image){image.hidden=true;byId('tulu-glyphs').textContent='';byId('tulu-status').textContent='Run a shaping check for the current text.'}
  }
  if(input){update();input.addEventListener('input',update);size.addEventListener('input',update);preset.addEventListener('change',()=>{input.value=preset.value;update()})}
  for(const el of elements){
    const id=el.dataset.fontId,url=el.dataset.font||el.dataset.glyphFont
    if(!faces.has(id)){
      const family='Tulu_'+id.replace(/-/g,'_')
      faces.set(id,new FontFace(family,'url("'+url+'")').load().then(f=>{document.fonts.add(f);return family}))
    }
    faces.get(id).then(f=>{el.style.fontFamily=f;el.classList.add('tulu-font-loaded');const status=el.parentElement.querySelector('[data-font-status]');if(status)status.textContent='Local font loaded'}).catch(()=>{el.textContent='Font unavailable';el.classList.add('tulu-font-failed');const status=el.parentElement.querySelector('[data-font-status]');if(status)status.textContent='Font failed to load; preview unavailable'})
  }
  const search=byId('tulu-search'),encoding=byId('tulu-encoding')
  if(search){
    function filter(){let count=0;for(const card of document.querySelectorAll('[data-encoding]')){card.hidden=!(card.dataset.search.includes(search.value.toLowerCase().trim())&&(!encoding.value||encoding.value===card.dataset.encoding));if(!card.hidden)count++}byId('tulu-results').textContent=count+' font versions'}
    search.addEventListener('input',filter);encoding.addEventListener('change',filter);filter()
  }
  const run=byId('tulu-run')
  if(run)run.addEventListener('click',async()=>{
    const text=input.value,renderSize=size.value,status=byId('tulu-status'),image=byId('tulu-render')
    run.disabled=true;image.hidden=true;status.textContent='Shaping…';byId('tulu-glyphs').textContent=''
    try{
      const res=await fetch(run.dataset.endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text,size:renderSize})})
      const body=await res.json();if(text!==input.value||renderSize!==size.value)return
      if(!res.ok||!body.ok)throw new Error(body.error||'Rendering failed')
      image.src=body.image;image.hidden=false;status.textContent=body.missingGlyphs+' missing glyph(s). '+body.note
      byId('tulu-glyphs').textContent=JSON.stringify(body.glyphs,null,2)
    }catch(e){status.textContent=e.message}finally{run.disabled=false}
  })
})()
