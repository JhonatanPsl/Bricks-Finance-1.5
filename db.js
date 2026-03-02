const DB_NAME='psl_controle_bricks', DB_VER=2;

function reqPromise(req){
  return new Promise((res, rej) => {
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

function openDB(){
  return new Promise((res,rej)=>{
    const r=indexedDB.open(DB_NAME,DB_VER);
    r.onupgradeneeded=()=>{
      const db=r.result;

      if(!db.objectStoreNames.contains('vendas')){
        const s=db.createObjectStore('vendas',{keyPath:'id',autoIncrement:true});
        s.createIndex('mes','mes');
      }

      if(!db.objectStoreNames.contains('parcelas')){
        const s=db.createObjectStore('parcelas',{keyPath:'id',autoIncrement:true});
        s.createIndex('vencMes','vencMes');
        s.createIndex('vendaId','vendaId');
      }

      if(!db.objectStoreNames.contains('caixa')){
        const s=db.createObjectStore('caixa',{keyPath:'id',autoIncrement:true});
        s.createIndex('dataISO','dataISO');
        s.createIndex('parcelaId','parcelaId',{unique:true});
      }

      if(!db.objectStoreNames.contains('estoque')){
        const s=db.createObjectStore('estoque',{keyPath:'id',autoIncrement:true});
        s.createIndex('status','status'); // em_estoque | vendido
        s.createIndex('mesCompra','mesCompra');
      }

      if(!db.objectStoreNames.contains('clientes')){
        const s=db.createObjectStore('clientes',{keyPath:'id',autoIncrement:true});
        s.createIndex('nome','nome');
      }
    };
    r.onsuccess=()=>res(r.result);
    r.onerror=()=>rej(r.error);
  });
}

async function tx(store, mode, fn){
  const db = await openDB();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    try{ out = fn(s); }catch(err){ rej(err); return; }

    if(out && typeof out === 'object' && 'onsuccess' in out && 'onerror' in out){
      reqPromise(out).then(v=>{ t.oncomplete=()=>res(v); t.onerror=()=>rej(t.error); }).catch(rej);
      return;
    }

    Promise.resolve(out).then(v=>{ t.oncomplete=()=>res(v); t.onerror=()=>rej(t.error); }).catch(rej);
  });
}

const DB={
  add:(st,obj)=>tx(st,'readwrite',s=>s.add(obj)),
  put:(st,obj)=>tx(st,'readwrite',s=>s.put(obj)),
  del:(st,id)=>tx(st,'readwrite',s=>s.delete(id)),
  get:(st,id)=>tx(st,'readonly',s=>s.get(id)),
  all:(st)=>tx(st,'readonly',s=>reqPromise(s.getAll())),
  byIndex:(st,idx,key)=>tx(st,'readonly',s=>reqPromise(s.index(idx).getAll(key))),
  clear:(st)=>tx(st,'readwrite',s=>s.clear()),
};
