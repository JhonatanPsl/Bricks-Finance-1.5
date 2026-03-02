
const MESES=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const $=id=>document.getElementById(id);
const fmt=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const now=new Date();
let state={mes:now.getMonth()+1,ano:now.getFullYear(),tab:'vendas',deferred:null};
const mm=()=>String(state.mes).padStart(2,'0')+'/'+state.ano;
const round2=n=>Math.round(Number(n)*100)/100;
const monthAdd=(mmyyyy,add)=>{let[m,y]=mmyyyy.split('/').map(Number);m+=add;while(m>12){m-=12;y++;}while(m<1){m+=12;y--;}return String(m).padStart(2,'0')+'/'+y;};

function showFatal(msg){ try{ alert('Erro no app: '+msg); }catch(e){} }
window.addEventListener('error',e=>showFatal(e.message||'erro'));
window.addEventListener('unhandledrejection',e=>showFatal(e.reason?.message||String(e.reason||'promise rejeitada')));

window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault(); state.deferred=e;
  const b=$('installBtn'); if(!b) return;
  b.hidden=false;
  b.onclick=async()=>{ b.hidden=true; state.deferred.prompt(); await state.deferred.userChoice; state.deferred=null; };
});

(async()=>{ if('serviceWorker' in navigator){ try{ await navigator.serviceWorker.register('./service-worker.js'); }catch(e){} } })();

function escapeHTML(s){
  const map={'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#039;'};
  return String(s||'').replace(/[&<>\"']/g,c=>map[c]);
}
function parseMoney(v){
  const s=String(v||'').trim(); if(!s) return 0;
  const norm=(s.includes(',') && /,[0-9]{1,2}$/.test(s)) ? s.replace(/\./g,'').replace(',','.') : s.replace(',','.');
  const n=Number(norm); return isFinite(n)?n:0;
}
function fileToDataURL(file){
  if(!file||!file.size) return Promise.resolve('');
  return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=()=>rej(r.error);r.readAsDataURL(file);});
}

function setTab(tab){
  state.tab=tab;
  document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  document.querySelectorAll('.pane').forEach(p=>p.classList.remove('show'));
  const pane=$('pane-'+tab); if(pane) pane.classList.add('show');
  renderAll();
}

function fillMonthYear(){
  $('mesSelect').innerHTML=MESES.map((m,i)=>`<option value="${i+1}">${m}</option>`).join('');
  const ys=[]; for(let y=now.getFullYear()-3;y<=now.getFullYear()+3;y++) ys.push(y);
  $('anoSelect').innerHTML=ys.map(y=>`<option value="${y}">${y}</option>`).join('');
  $('mesSelect').value=String(state.mes); $('anoSelect').value=String(state.ano);
  $('mesSelect').onchange=()=>{state.mes=Number($('mesSelect').value);renderAll();};
  $('anoSelect').onchange=()=>{state.ano=Number($('anoSelect').value);renderAll();};
}

function openModal(title, fieldsHTML, onSubmit){
  const modal=$('modal'); const form=$('modalForm');
  $('modalTitle').textContent=title;

  const fields=Array.isArray(fieldsHTML)?fieldsHTML:[];
  form.innerHTML = fields.join('') + `
    <div class="actions">
      <button type="button" class="btn" id="cancelBtn">Cancelar</button>
      <button type="submit" class="btn primary">Salvar</button>
    </div>
    <div class="small full">Offline: dados só no aparelho. Faça backup.</div>
  `;
  modal.hidden=false;

  // iOS: garante que o topo apareça e foque no primeiro campo
  try{
    form.scrollTop = 0;
    setTimeout(()=>{
      const first = form.querySelector('input,select,textarea');
      if(first && first.focus) first.focus();
    }, 80);
  }catch(e){}

  $('modalClose').onclick=()=>{modal.hidden=true;};
  $('cancelBtn').onclick=()=>{modal.hidden=true;};
  form.onsubmit=async(e)=>{e.preventDefault();await onSubmit(new FormData(form));modal.hidden=true;renderAll();};
}

function banner(msg){
  // aviso simples no topo (alert já funciona, mas banner é mais suave)
  alert(msg);
}

async function caixaSaldo(){
  const mov=await DB.all('caixa');
  return mov.reduce((a,m)=>a+(m.tipo==='entrada'?Number(m.valor):-Number(m.valor)),0);
}
async function creditParcela(parcelaId,valor,descricao){
  await DB.add('caixa',{tipo:'entrada',valor:Number(valor),descricao,dataISO:new Date().toISOString(),parcelaId}).catch(()=>{});
}
async function estornarParcela(parcelaId){
  const mov=await DB.all('caixa');
  const m=mov.find(x=>x.parcelaId===parcelaId);
  if(m) await DB.del('caixa',m.id);
}

async function estoqueValor(){
  const items=await DB.byIndex('estoque','status','em_estoque');
  return items.reduce((a,i)=>a+(Number(i.valorCompra)+Number(i.gastoReparo||0)),0);
}

async function createParcelas(venda){
  const total=Number(venda.valorVenda), lucro=Number(venda.lucro), mesVenda=venda.mes;
  if(venda.forma==='À vista' || venda.parcelasTotal<=1){
    const pid=await DB.add('parcelas',{vendaId:venda.id,numero:1,total:1,valor:total,lucro,vencMes:mesVenda,pago:true});
    await creditParcela(pid,total,`Venda #${venda.id} à vista`);
    return;
  }
  const n=Math.max(2,Number(venda.parcelasTotal||2));
  let entrada=Math.max(0,Number(venda.entrada||0)); if(entrada>total) entrada=total;

  if(entrada>0){
    const lucEnt= total>0 ? (lucro*(entrada/total)) : 0;
    const pid=await DB.add('parcelas',{vendaId:venda.id,numero:0,total:n,valor:round2(entrada),lucro:round2(lucEnt),vencMes:mesVenda,pago:true});
    await creditParcela(pid,entrada,`Entrada venda #${venda.id}`);
  }

  const restante=round2(total-entrada);
  const lucRest=round2(lucro-(total>0?(lucro*(entrada/total)):0));
  if(restante<=0) return;

  const base=round2(restante/n);
  const vals=Array(n).fill(base);
  vals[n-1]=round2(vals[n-1] + round2(restante - vals.reduce((a,b)=>a+b,0)));

  const lbase=round2(lucRest/n);
  const lucs=Array(n).fill(lbase);
  lucs[n-1]=round2(lucs[n-1] + round2(lucRest - lucs.reduce((a,b)=>a+b,0)));

  for(let i=0;i<n;i++){
    await DB.add('parcelas',{vendaId:venda.id,numero:i+1,total:n,valor:vals[i],lucro:lucs[i],vencMes:monthAdd(mesVenda,i+1),pago:false});
  }
}

function vendaHTML(v, cliente){
  const badge=v.forma==='A prazo'?`<span class="badge warn">A prazo • ${v.parcelasTotal}x</span>`:`<span class="badge ok">À vista</span>`;
  const img=v.fotoDataURL?`<img src="${v.fotoDataURL}" alt="foto"/>`:'';
  const ent=(v.forma==='A prazo'&&Number(v.entrada)>0)?` • entrada ${fmt(v.entrada)}`:'';
  const cli=cliente?` • ${escapeHTML(cliente.nome)}${cliente.telefone?(' ('+escapeHTML(cliente.telefone)+')'):''}`:'';
  const est=v.estoqueItemId?` • saiu do estoque #${v.estoqueItemId}`:'';
  return `<div class="item">
    <div class="left">
      <div class="thumb">${img}</div>
      <div style="min-width:0">
        <div class="title">${escapeHTML(v.produto)}</div>
        <div class="meta">${v.mes} • venda ${fmt(v.valorVenda)} • lucro ${fmt(v.lucro)}${ent}${cli}${est}</div>
        <div class="meta">compra ${fmt(v.valorCompra)} • reparo ${fmt(v.gastoReparo)}</div>
      </div>
    </div>
    <div class="right">
      ${badge}
      <button class="iconBtn" data-act="editVenda" data-id="${v.id}">✏️</button>
      <button class="iconBtn" data-act="delVenda" data-id="${v.id}">🗑</button>
    </div>
  </div>`;
}

function parcelaHTML(p, venda){
  const tipo=p.numero===0?'Entrada':`Parcela ${p.numero}/${p.total}`;
  const badge=p.pago?`<span class="badge ok">PAGA</span>`:`<span class="badge warn">PENDENTE</span>`;
  const action=p.pago?`<button class="iconBtn" data-act="unpayParcela" data-id="${p.id}">↩</button>`:`<button class="iconBtn" data-act="payParcela" data-id="${p.id}">✔</button>`;
  return `<div class="item">
    <div class="left">
      <div class="thumb"></div>
      <div style="min-width:0">
        <div class="title">${escapeHTML(venda?.produto||'Venda')}</div>
        <div class="meta">${tipo} • vence ${p.vencMes} • valor ${fmt(p.valor)} • lucro ${fmt(p.lucro)}</div>
      </div>
    </div>
    <div class="right">${badge}${action}</div>
  </div>`;
}

function caixaHTML(m){
  const badge=m.tipo==='entrada'?`<span class="badge ok">ENTRADA</span>`:`<span class="badge warn">SAÍDA</span>`;
  return `<div class="item">
    <div class="left">
      <div class="thumb"></div>
      <div style="min-width:0">
        <div class="title">${escapeHTML(m.descricao||'Movimento')}</div>
        <div class="meta">${new Date(m.dataISO).toLocaleString('pt-BR')}</div>
      </div>
    </div>
    <div class="right">${badge}<span class="badge">${fmt(m.valor)}</span></div>
  </div>`;
}

function estoqueHTML(i){
  const img=i.fotoDataURL?`<img src="${i.fotoDataURL}" alt="foto"/>`:'';
  const total=Number(i.valorCompra)+Number(i.gastoReparo||0);
  return `<div class="item">
    <div class="left">
      <div class="thumb">${img}</div>
      <div style="min-width:0">
        <div class="title">${escapeHTML(i.produto)}</div>
        <div class="meta">compra ${fmt(i.valorCompra)} • reparo ${fmt(i.gastoReparo||0)} • total ${fmt(total)} • ${i.mesCompra}</div>
      </div>
    </div>
    <div class="right">
      <span class="badge ok">EM ESTOQUE</span>
      <button class="iconBtn" data-act="editItem" data-id="${i.id}">✏️</button>
      <button class="iconBtn" data-act="delItem" data-id="${i.id}">🗑</button>
    </div>
  </div>`;
}

async function renderCards(){
  const mmyy=mm();
  const parcelas=await DB.byIndex('parcelas','vencMes',mmyy);
  const pagas=parcelas.filter(p=>p.pago);
  $('recebidoMes').textContent=fmt(pagas.reduce((a,p)=>a+Number(p.valor),0));
  $('lucroMes').textContent=fmt(pagas.reduce((a,p)=>a+Number(p.lucro),0));
  $('saldoCaixa').textContent=fmt(await caixaSaldo());
  $('valorEstoque').textContent=fmt(await estoqueValor());
}

async function renderVendas(){
  const vendas=(await DB.byIndex('vendas','mes',mm())).sort((a,b)=>b.id-a.id);
  const clientes=await DB.all('clientes'); const cmap=new Map(clientes.map(c=>[c.id,c]));
  $('vendasList').innerHTML=vendas.map(v=>vendaHTML(v,cmap.get(v.clienteId))).join('') || `<div class="hint">Sem vendas em ${mm()}. Toque em <b>+ Nova venda</b>.</div>`;
}

async function renderEstoque(){
  const items=(await DB.byIndex('estoque','status','em_estoque')).sort((a,b)=>b.id-a.id);
  $('estoqueList').innerHTML=items.map(estoqueHTML).join('') || `<div class="hint">Sem itens em estoque. Toque em <b>+ Novo item</b>.</div>`;
}

async function renderParcelas(){
  const parcelas=(await DB.byIndex('parcelas','vencMes',mm())).sort((a,b)=>b.id-a.id);
  const vendas=await DB.all('vendas'); const map=new Map(vendas.map(v=>[v.id,v]));
  $('parcelasList').innerHTML=parcelas.map(p=>parcelaHTML(p,map.get(p.vendaId))).join('') || `<div class="hint">Sem parcelas vencendo em ${mm()}.</div>`;
}

async function renderGrafico(){
  const canvas=$('lucroChart'); if(!canvas) return;
  const ctx=canvas.getContext('2d');
  const parcelas=await DB.all('parcelas');
  const pagas=parcelas.filter(p=>p.pago);

  // últimos 12 meses (inclui atual)
  const labels=[]; const values=[];
  let cur=mm();
  for(let i=11;i>=0;i--){
    const m=monthAdd(cur,-i);
    labels.push(m);
    const soma=pagas.filter(p=>p.vencMes===m).reduce((a,p)=>a+Number(p.lucro),0);
    values.push(round2(soma));
  }

  // desenhar simples
  const W=canvas.width, H=canvas.height;
  ctx.clearRect(0,0,W,H);

  const pad=36;
  const max=Math.max(10, ...values);
  const min=0;
  const xStep=(W-pad*2)/(labels.length-1);
  const y=(val)=> H-pad - ((val-min)/(max-min))* (H-pad*2);

  // grid
  ctx.globalAlpha=0.25;
  for(let i=0;i<=4;i++){
    const yy=pad + i*(H-pad*2)/4;
    ctx.beginPath(); ctx.moveTo(pad,yy); ctx.lineTo(W-pad,yy); ctx.stroke();
  }
  ctx.globalAlpha=1;

  // line
  ctx.beginPath();
  values.forEach((v,i)=>{
    const xx=pad + i*xStep;
    const yy=y(v);
    if(i===0) ctx.moveTo(xx,yy); else ctx.lineTo(xx,yy);
  });
  ctx.stroke();

  // dots + labels (só alguns pra não poluir)
  values.forEach((v,i)=>{
    const xx=pad + i*xStep, yy=y(v);
    ctx.beginPath(); ctx.arc(xx,yy,3,0,Math.PI*2); ctx.fill();
    if(i===0||i===labels.length-1||i===Math.floor(labels.length/2)){
      ctx.fillText(labels[i], xx-18, H-10);
    }
  });

  // title value
  ctx.fillText('Lucro por mês (R$)', pad, 18);
}

async function renderCaixa(){
  const mov=(await DB.all('caixa')).sort((a,b)=>(b.dataISO||'').localeCompare(a.dataISO||''));
  $('caixaList').innerHTML=mov.map(caixaHTML).join('') || `<div class="hint">Sem movimentações.</div>`;
}

async function renderAll(){
  await renderCards();
  if(state.tab==='vendas') await renderVendas();
  if(state.tab==='estoque') await renderEstoque();
  if(state.tab==='parcelas') await renderParcelas();
  if(state.tab==='grafico') await renderGrafico();
  if(state.tab==='caixa') await renderCaixa();
}

async function novoClienteFlow(){
  return new Promise((resolve)=>{
    openModal('Novo cliente',[
      `<div class="field full"><label>Nome</label><input name="nome" required placeholder="Ex: João"/></div>`,
      `<div class="field"><label>Telefone</label><input name="telefone" inputmode="tel" placeholder="(51) 99999-9999"/></div>`,
      `<div class="field full"><label>Observação</label><input name="obs" placeholder="Ex: busca na hora do almoço"/></div>`,
    ], async(fd)=>{
      const c={nome:fd.get('nome'),telefone:fd.get('telefone')||'',obs:fd.get('obs')||''};
      const id=await DB.add('clientes',c); c.id=id; await DB.put('clientes',c);
      resolve(c);
    });
  });
}

async function novaVenda(){
  const clientes=(await DB.all('clientes')).sort((a,b)=>(a.nome||'').localeCompare(b.nome||''));
  const itens=(await DB.byIndex('estoque','status','em_estoque')).sort((a,b)=>b.id-a.id);

  const cliOptions = ['<option value="">(Sem cliente)</option>'].concat(clientes.map(c=>`<option value="${c.id}">${escapeHTML(c.nome)}${c.telefone?(' - '+escapeHTML(c.telefone)):""}</option>`)).join('');
  const itemOptions = ['<option value="">(Não usar estoque)</option>'].concat(itens.map(i=>`<option value="${i.id}">#${i.id} - ${escapeHTML(i.produto)}</option>`)).join('');

  openModal('Nova venda',[
    `<div class="field full"><label>Produto</label><input name="produto" required placeholder="Ex: iPhone XR 64GB"/></div>`,
    `<div class="field full"><label>Vender item do estoque</label><select name="estoqueItemId" id="estoqueSelect">${itemOptions}</select></div>`,
    `<div class="field"><label>Valor compra (R$)</label><input name="valorCompra" inputmode="decimal" placeholder="450,00"/></div>`,
    `<div class="field"><label>Gasto reparo (R$)</label><input name="gastoReparo" inputmode="decimal" placeholder="75,00"/></div>`,
    `<div class="field"><label>Valor venda (R$)</label><input name="valorVenda" inputmode="decimal" required placeholder="700,00"/></div>`,
    `<div class="field"><label>Forma</label><select name="forma"><option>À vista</option><option>A prazo</option></select></div>`,
    `<div class="field"><label>Entrada (R$)</label><input name="entrada" inputmode="decimal" placeholder="0"/></div>`,
    `<div class="field"><label>Parcelas</label><input name="parcelasTotal" inputmode="numeric" placeholder="2"/></div>`,
    `<div class="field full"><label>Cliente</label><select name="clienteId" id="clienteSelect">${cliOptions}</select></div>`,
    `<div class="field full"><button type="button" class="btn" id="btnNovoCliente">+ Cadastrar cliente</button></div>`,
    `<div class="field full"><label>Foto do produto</label><input name="foto" type="file" accept="image/*"/></div>`
  ], async(fd)=>{
    const estoqueItemId = Number(fd.get('estoqueItemId')||0) || null;
    let fromEstoque=null;
    if(estoqueItemId){
      fromEstoque=await DB.get('estoque',estoqueItemId);
      if(fromEstoque){
        // override campos básicos
        fd.set ? null : null;
      }
    }

    let produto=fd.get('produto');
    let valorCompra=parseMoney(fd.get('valorCompra'));
    let gastoReparo=parseMoney(fd.get('gastoReparo'));
    let fotoDataURL='';

    // foto manual
    const foto=fd.get('foto');
    if(foto && foto.size) fotoDataURL=await fileToDataURL(foto);

    // se veio do estoque, prioriza estoque
    if(fromEstoque){
      produto=fromEstoque.produto;
      valorCompra=Number(fromEstoque.valorCompra);
      gastoReparo=Number(fromEstoque.gastoReparo||0);
      if(!fotoDataURL) fotoDataURL=fromEstoque.fotoDataURL||'';
    }

    const valorVenda=parseMoney(fd.get('valorVenda'));
    const forma=fd.get('forma');
    const entrada=parseMoney(fd.get('entrada'));
    const parcelasTotal=Math.max(1, Number(fd.get('parcelasTotal')||1));
    const clienteId = Number(fd.get('clienteId')||0) || null;

    const venda={
      produto,valorCompra,gastoReparo,valorVenda,
      lucro:round2(valorVenda-(valorCompra+gastoReparo)),
      forma,
      entrada:(forma==='A prazo')?entrada:0,
      parcelasTotal:(forma==='A prazo')?Math.max(2,parcelasTotal):1,
      fotoDataURL,
      mes:mm(),
      dataISO:new Date().toISOString(),
      clienteId,
      estoqueItemId
    };

    const id=await DB.add('vendas',venda); venda.id=id; await DB.put('vendas',venda);
    await createParcelas(venda);

    if(fromEstoque){
      fromEstoque.status='vendido';
      fromEstoque.vendaId=id;
      fromEstoque.vendidoEm=new Date().toISOString();
      await DB.put('estoque',fromEstoque);
    }
  });

  // handlers inside modal
  const btn=$('btnNovoCliente');
  if(btn){
    btn.onclick=async()=>{
      const c=await novoClienteFlow();
      // reabrir venda? melhor: só avisa e usuário escolhe no select depois (modal de cliente fecha e volta pra venda?)
      banner(`Cliente cadastrado: ${c.nome}. Agora selecione ele na venda.`);
    };
  }
}

async function novoItem(){
  openModal('Novo item (estoque)',[
    `<div class="field full"><label>Produto</label><input name="produto" required placeholder="Ex: iPhone 11 128GB"/></div>`,
    `<div class="field"><label>Valor compra (R$)</label><input name="valorCompra" inputmode="decimal" placeholder="782,00"/></div>`,
    `<div class="field"><label>Gasto reparo (R$)</label><input name="gastoReparo" inputmode="decimal" placeholder="0"/></div>`,
    `<div class="field full"><label>Foto</label><input name="foto" type="file" accept="image/*"/></div>`
  ], async(fd)=>{
    const item={
      produto:fd.get('produto'),
      valorCompra:parseMoney(fd.get('valorCompra')),
      gastoReparo:parseMoney(fd.get('gastoReparo')),
      fotoDataURL:await fileToDataURL(fd.get('foto')),
      status:'em_estoque',
      mesCompra:mm(),
      dataISO:new Date().toISOString()
    };
    const id=await DB.add('estoque',item); item.id=id; await DB.put('estoque',item);
  });
}

async function editarItem(id){
  const i=await DB.get('estoque',id); if(!i) return;
  openModal(`Editar item #${id}`,[
    `<div class="field full"><label>Produto</label><input name="produto" required value="${escapeHTML(i.produto)}"/></div>`,
    `<div class="field"><label>Valor compra (R$)</label><input name="valorCompra" inputmode="decimal" value="${i.valorCompra}"/></div>`,
    `<div class="field"><label>Gasto reparo (R$)</label><input name="gastoReparo" inputmode="decimal" value="${i.gastoReparo||0}"/></div>`,
    `<div class="field full"><label>Trocar foto (opcional)</label><input name="foto" type="file" accept="image/*"/></div>`
  ], async(fd)=>{
    const foto=fd.get('foto'); const fotoDataURL=(foto && foto.size) ? await fileToDataURL(foto) : (i.fotoDataURL||'');
    const ni={...i,
      produto:fd.get('produto'),
      valorCompra:parseMoney(fd.get('valorCompra')),
      gastoReparo:parseMoney(fd.get('gastoReparo')),
      fotoDataURL
    };
    await DB.put('estoque',ni);
  });
}

async function deletarItem(id){
  if(!confirm('Excluir item do estoque?')) return;
  await DB.del('estoque',id);
}

async function editarVenda(id){
  const v=await DB.get('vendas',id); if(!v) return;
  openModal(`Editar venda #${id}`,[
    `<div class="field full"><label>Produto</label><input name="produto" required value="${escapeHTML(v.produto)}"/></div>`,
    `<div class="field"><label>Valor compra (R$)</label><input name="valorCompra" inputmode="decimal" value="${v.valorCompra}"/></div>`,
    `<div class="field"><label>Gasto reparo (R$)</label><input name="gastoReparo" inputmode="decimal" value="${v.gastoReparo}"/></div>`,
    `<div class="field"><label>Valor venda (R$)</label><input name="valorVenda" inputmode="decimal" required value="${v.valorVenda}"/></div>`,
    `<div class="field"><label>Forma</label><select name="forma"><option ${v.forma==='À vista'?'selected':''}>À vista</option><option ${v.forma==='A prazo'?'selected':''}>A prazo</option></select></div>`,
    `<div class="field"><label>Entrada (R$)</label><input name="entrada" inputmode="decimal" value="${v.entrada||0}"/></div>`,
    `<div class="field"><label>Parcelas</label><input name="parcelasTotal" inputmode="numeric" value="${v.parcelasTotal||1}"/></div>`,
    `<div class="field full"><label>Trocar foto (opcional)</label><input name="foto" type="file" accept="image/*"/></div>`,
    `<div class="small full">⚠️ Editar recria parcelas e estorna do caixa as que estavam pagas.</div>`
  ], async(fd)=>{
    const parcelas=await DB.byIndex('parcelas','vendaId',id);
    for(const p of parcelas){ if(p.pago) await estornarParcela(p.id); await DB.del('parcelas',p.id); }
    const foto=fd.get('foto'); const fotoDataURL=(foto&&foto.size)?await fileToDataURL(foto):v.fotoDataURL;

    const forma=fd.get('forma');
    const valorCompra=parseMoney(fd.get('valorCompra'));
    const gastoReparo=parseMoney(fd.get('gastoReparo'));
    const valorVenda=parseMoney(fd.get('valorVenda'));
    const entrada=parseMoney(fd.get('entrada'));
    const parcelasTotal=Math.max(1, Number(fd.get('parcelasTotal')||1));

    const nv={...v,
      produto:fd.get('produto'),
      valorCompra,gastoReparo,valorVenda,
      lucro:round2(valorVenda-(valorCompra+gastoReparo)),
      forma,
      entrada:(forma==='A prazo')?entrada:0,
      parcelasTotal:(forma==='A prazo')?Math.max(2,parcelasTotal):1,
      fotoDataURL
    };
    await DB.put('vendas',nv);
    await createParcelas(nv);
  });
}

async function deletarVenda(id){
  if(!confirm('Excluir esta venda? (remove parcelas e estorna caixa)')) return;
  const v=await DB.get('vendas',id);
  const parcelas=await DB.byIndex('parcelas','vendaId',id);
  for(const p of parcelas){ if(p.pago) await estornarParcela(p.id); await DB.del('parcelas',p.id); }
  await DB.del('vendas',id);

  // se saiu do estoque, volta pro estoque
  if(v?.estoqueItemId){
    const item=await DB.get('estoque',v.estoqueItemId);
    if(item){
      item.status='em_estoque';
      delete item.vendaId;
      delete item.vendidoEm;
      await DB.put('estoque',item);
    }
  }
}

async function payParcela(id){
  const p=await DB.get('parcelas',id); if(!p||p.pago) return;
  p.pago=true; await DB.put('parcelas',p);
  const tipo=p.numero===0?'Entrada':'Parcela';
  await creditParcela(p.id,p.valor,`${tipo} venda #${p.vendaId}`);
}
async function unpayParcela(id){
  const p=await DB.get('parcelas',id); if(!p||!p.pago) return;
  p.pago=false; await DB.put('parcelas',p);
  await estornarParcela(p.id);
}

async function exportBackup(){
  const payload={version:7,exportedAt:new Date().toISOString(),
    vendas:await DB.all('vendas'),
    parcelas:await DB.all('parcelas'),
    caixa:await DB.all('caixa'),
    estoque:await DB.all('estoque'),
    clientes:await DB.all('clientes')
  };
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob); const a=document.createElement('a');
  a.href=url; a.download=`psl_bricks_backup_${Date.now()}.json`; a.click(); URL.revokeObjectURL(url);
}
async function importBackup(file){
  if(!file) return;
  const payload=JSON.parse(await file.text());
  if(!payload?.vendas || !payload?.parcelas) return alert('Backup inválido.');
  if(!confirm('Importar backup vai substituir TODOS os dados. Continuar?')) return;
  await DB.clear('vendas'); await DB.clear('parcelas'); await DB.clear('caixa'); await DB.clear('estoque'); await DB.clear('clientes');
  for(const v of (payload.vendas||[])) await DB.add('vendas',v);
  for(const p of (payload.parcelas||[])) await DB.add('parcelas',p);
  for(const c of (payload.caixa||[])) await DB.add('caixa',c);
  for(const i of (payload.estoque||[])) await DB.add('estoque',i);
  for(const cl of (payload.clientes||[])) await DB.add('clientes',cl);
  alert('Backup importado!');
}

// AVISO ao abrir: parcelas vencendo (pendentes) no mês atual
async function avisoParcelas(){
  const current = String(now.getMonth()+1).padStart(2,'0')+'/'+now.getFullYear();
  const parcelas=await DB.byIndex('parcelas','vencMes',current);
  const pend=parcelas.filter(p=>!p.pago);
  if(pend.length){
    const total=pend.reduce((a,p)=>a+Number(p.valor),0);
    banner(`🔔 Você tem ${pend.length} parcela(s) PENDENTE(s) vencendo em ${current}.\nTotal: ${fmt(total)}\nVá na aba Parcelas para dar baixa.`);
  }
}

document.addEventListener('click', async(e)=>{
  const act=e.target?.dataset?.act;
  const id=e.target?.dataset?.id?Number(e.target.dataset.id):null;
  if(!act) return;
  if(act==='editVenda') return editarVenda(id);
  if(act==='delVenda') return deletarVenda(id);
  if(act==='payParcela') return payParcela(id);
  if(act==='unpayParcela') return unpayParcela(id);
  if(act==='editItem') return editarItem(id);
  if(act==='delItem') return deletarItem(id);
});

(async function init(){
  // garante modal fechado
  const m=$('modal'); if(m) m.hidden=true;

  fillMonthYear();
  document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>setTab(b.dataset.tab));
  $('btnNovaVenda').onclick=novaVenda;
  $('btnExportar').onclick=exportBackup;
  $('importFile').onchange=(e)=>importBackup(e.target.files[0]);
  const btnNovoItem=$('btnNovoItem'); if(btnNovoItem) btnNovoItem.onclick=novoItem;

  setTab('vendas');
  await avisoParcelas();
})();
