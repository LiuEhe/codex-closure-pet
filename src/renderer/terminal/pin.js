window.notes.listen(rows=>{
  document.body.replaceChildren(...rows.map(({text,color})=>{
    const note=document.createElement('article')
    note.className='sheet '+color
    note.textContent=text
    return note
  }))
})
