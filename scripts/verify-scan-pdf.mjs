// Local fixture only. The browser's uploaded index is not proof of a PDF text layer.
export async function verifyScanPdf(bytes,count,expected){
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs')
  const reader=getDocument({data:Uint8Array.from(bytes),isEvalSupported:false,useSystemFonts:true,useWasm:false,
    disableAutoFetch:true,disableStream:true,enableXfa:false,stopAtErrors:false,maxImageSize:40000000,isOffscreenCanvasSupported:false})
  try{
    const pdf=await reader.promise
    if(pdf.numPages!==count||count<1||count>400)return false
    const checkOne=typeof expected==='number'
    for(let n=checkOne?expected:1;n<=(checkOne?expected:count);n++){
      const page=await pdf.getPage(n)
      const {items}=await page.getTextContent()
      const text=items.map(it=>'str' in it?it.str+(it.hasEOL?'\n':''):'').join('').replaceAll('\0','').trim()
      page.cleanup()
      if(text!==(checkOne?'':expected[n-1]))return false
    }
    return true
  }catch{return false}
  finally{await reader.destroy()}
}
