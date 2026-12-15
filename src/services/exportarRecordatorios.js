const soles=n=>n==null?'—':'S/ '+Number(n).toFixed(2)
const nombre=(ext)=>'cobranzas_'+new Date().toISOString().slice(0,10)+'.'+ext
export function descargarArchivo(archivo){
 const url=URL.createObjectURL(archivo),a=document.createElement('a')
 a.href=url;a.download=archivo.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export async function crearExcelRecordatorios({titulo,fecha,filas,historial}){
 const {default:ExcelJS}=await import('exceljs')
 const w=new ExcelJS.Workbook(),s=w.addWorksheet('Cobranzas')
 s.columns=[{key:'nombre',width:38},{key:'asesor',width:28},{key:'detalle',width:65},{key:'saldo',width:20},{key:'estado',width:35}]
 s.mergeCells('A1:E1');s.getCell('A1').value='PRÉSTAMOS JHAIRO | '+titulo;s.getCell('A1').font={bold:true,size:16,color:{argb:'FFFFFFFF'}};s.getCell('A1').fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF1E4D3D'}}
 s.mergeCells('A2:E2');s.getCell('A2').value='Fecha del reporte: '+fecha+' | Información confidencial'
 s.addRow(['Cliente','Comisionista',historial?'Fecha de envío':'Cuotas pendientes',historial?'Saldo informado (S/)':'Saldo pendiente (S/)','Estado'])
 s.getRow(3).font={bold:true,color:{argb:'FFFFFFFF'}};s.getRow(3).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF1E4D3D'}}
 filas.forEach(f=>{const r=s.addRow(f);r.alignment={vertical:'top',wrapText:true};r.getCell(4).numFmt='#,##0.00';r.height=Math.max(32,Math.ceil(String(f.detalle||'').length/55)*17)})
 if(!historial){const r=s.addRow(['TOTAL','','',filas.reduce((a,f)=>a+Number(f.saldo||0),0),'']);r.font={bold:true};r.getCell(4).numFmt='#,##0.00'}
 s.views=[{state:'frozen',ySplit:3}];s.autoFilter='A3:E'+(3+filas.length)
 return new File([await w.xlsx.writeBuffer()],nombre('xlsx'),{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}
// PDF paginado, fuentes estándar PDF y codificación WinAnsi. Todo local.
export function crearPdfRecordatorios({titulo,fecha,filas,historial}){
 const encode=s=>String(s??'').replace(/[–—]/g,'-').replace(/…/g,'...').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/[^\x20-\x7e\xa0-\xff]/g,'?').replace(/([\\()])/g,'\\$1')
 const wrap=(v,n)=>{const out=[];let l='';for(const w of String(v??'').split(/\s+/)){if(w.length>n){if(l){out.push(l);l=''}for(let i=0;i<w.length;i+=n)out.push(w.slice(i,i+n));continue}if(l.length+w.length+1>n){out.push(l);l=w}else l+=(l?' ':'')+w}if(l)out.push(l);return out.length?out:['']}
 const pages=[];let p='',y=0
 const txt=(x,z,v,size=10,bold=false,color='0.12 0.18 0.15')=>{p+=color+' rg BT /'+(bold?'F2':'F1')+' '+size+' Tf 1 0 0 1 '+x+' '+z+' Tm ('+encode(v)+') Tj ET\n'}
 function nueva(){if(p)pages.push(p);p='';p+='0.118 0.302 0.239 rg 0 747 595 95 re f\n';txt(36,808,'PRÉSTAMOS JHAIRO',16,true,'1 1 1');wrap(titulo,70).slice(0,2).forEach((l,i)=>txt(36,787-i*13,l,11,true,'1 1 1'));txt(36,752,'Reporte: '+fecha+' | Confidencial',9,false,'1 1 1');y=724;txt(36,y,'Cliente / comisionista',10,true);txt(360,y,'Saldo (S/)',10,true);txt(458,y,'Estado',10,true);y-=18}
 nueva()
 for(const f of filas){
   const izquierda=[...wrap(f.nombre,48),...wrap(f.asesor,55),...wrap(f.detalle,60)],derecha=wrap(f.estado,22)
   let offset=0;const total=Math.max(izquierda.length,derecha.length,1)
   while(offset<total){if(y<76)nueva();const capacidad=Math.max(1,Math.floor((y-60)/13));const n=Math.min(total-offset,capacidad);const alto=n*13+9
     p+='0.94 0.96 0.95 rg 32 '+(y-alto+9)+' 531 '+alto+' re f\n'
     izquierda.slice(offset,offset+n).forEach((l,i)=>txt(36,y-i*13,l,9,offset+i===0))
     derecha.slice(offset,offset+n).forEach((l,i)=>txt(458,y-i*13,l,8))
     if(offset===0)txt(360,y,soles(f.saldo),10,true)
     y-=alto+4;offset+=n
   }
 }
 if(!historial){if(y<65)nueva();txt(36,y,'TOTAL PENDIENTE: '+soles(filas.reduce((a,f)=>a+Number(f.saldo||0),0)),13,true)}
 pages.push(p)
 const objetos=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']
 const refs=[]
 pages.forEach((s,i)=>{const pageId=objetos.length+1,streamId=pageId+1;refs.push(pageId+' 0 R');s+='0.3 0.35 0.32 rg BT /F1 9 Tf 1 0 0 1 36 28 Tm (Pagina '+(i+1)+' de '+pages.length+') Tj ET\n';objetos.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+streamId+' 0 R >>','<< /Length '+s.length+' >>\nstream\n'+s+'endstream')})
 objetos[1]='<< /Type /Pages /Count '+pages.length+' /Kids ['+refs.join(' ')+'] >>'
 let pdf='%PDF-1.4\n';const offsets=[0];objetos.forEach((o,i)=>{offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'})
 const xref=pdf.length;pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n'
 return new File([Uint8Array.from(pdf,c=>c.charCodeAt(0))],nombre('pdf'),{type:'application/pdf'})
}
