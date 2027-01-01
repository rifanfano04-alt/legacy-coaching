/* LEGACY QG · appli du coach · v1 (12/11/2026)
   Données : Supabase (projet Legacy-QG). Tout est chargé en mémoire au démarrage, chaque action écrit dans la base puis réaffiche. */
(function(){
'use strict';
const C=window.LEGACY_CFG;
const SB=window.supabase.createClient(C.url,C.key);
const $=id=>document.getElementById(id);

// ---------- dates / utilitaires ----------
const DAY=864e5, T0=new Date(); T0.setHours(12,0,0,0);
const d=n=>new Date(T0.getTime()+n*DAY);
const iso=x=>{const z=new Date(x);z.setMinutes(z.getMinutes()-z.getTimezoneOffset());return z.toISOString().slice(0,10)};
const TODAY=iso(T0);
const diff=x=>Math.round((new Date(x+'T12:00:00')-T0)/DAY);
const fmtS=x=>new Date(x+'T12:00:00').toLocaleDateString('fr-FR',{day:'numeric',month:'short'}).replace('.','');
const fmtL=x=>new Date(x+'T12:00:00').toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',month:'short'}).replace(/\./g,'');
const fmtJ=x=>new Date(x+'T12:00:00').toLocaleDateString('fr-FR',{weekday:'short',day:'numeric'}).replace('.','');
const eur=n=>(+n||0).toLocaleString('fr-FR')+' €';
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ini=s=>String(s||'?').split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
const prenom=s=>String(s||'').split(' ')[0];
const rel=x=>{const n=diff(x);return n===0?"aujourd'hui":n===-1?'hier':n===1?'demain':n<0?`il y a ${-n} j`:`dans ${n} j`};
const plus=(h,m)=>{const [a,b]=h.split(':').map(Number);const t=a*60+b+m;return String(Math.floor(t/60)%24).padStart(2,'0')+':'+String(t%60).padStart(2,'0')};
const hm=t=>t?String(t).slice(0,5):'';
// une ligne de la table agenda → un événement du QG (qg-v55 : plusieurs jours, répétition, jours retirés d'une série)
const agMap=e=>({id:e.id,d:e.date,h:hm(e.debut),e:hm(e.fin),t:e.titre,s:e.sous_titre||'',k:e.type,kind:e.kind,auto:e.auto,pid:e.prospect_id,gcal:e.gcal_id||null,meet:e.meet_url||null,df:e.date_fin||null,rep:e.repete||null,rf:e.repete_fin||null,sauf:e.sauf||[]});
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const monday=(wk)=>{const m=new Date(T0);m.setDate(T0.getDate()-((T0.getDay()+6)%7)+wk*7);return m};

// ---------- constantes métier ----------
// Tableau de closing (04/12) : les clés gardent les anciennes valeurs de la base (contacte = lead magnet envoyé, r1 = R1 calé, r2 = R2 fait)
const ETAPES=[{k:'nouveau',t:'A répondu'},{k:'contacte',t:'Lead magnet envoyé'},{k:'r1p',t:'R1 proposé'},{k:'r1',t:'R1 calé'},{k:'r1f',t:'R1 fait'},{k:'r2p',t:'R2 proposé'},{k:'r2c',t:'R2 calé'},{k:'r2',t:'R2 fait'},{k:'gagne',t:'Signé'},{k:'suivi',t:'À recontacter'},{k:'perdu',t:'Perdu'}];
const FLUX=['nouveau','contacte','r1p','r1','r1f','r2p','r2c','r2'];   // colonnes du tableau, dans l'ordre
const R1R2=['r1','r1f','r2p','r2c','r2'];                              // « en rendez-vous » : du R1 calé au R2 fait
const etapeT=k=>(ETAPES.find(e=>e.k===k)||{t:k}).t;
const BASE={nouveau:10,contacte:20,r1p:30,r1:40,r1f:55,r2p:60,r2c:70,r2:80,gagne:100,perdu:0,suivi:10};
const NEXT={nouveau:'Premier message',contacte:'Proposer le R1',lm:'Envoyer le lead magnet',r1p:'Caler le R1',r1:'R1 · appel découverte',r1f:'Proposer le R2',r2p:'Caler le R2',r2c:"R2 · présenter l'offre",r2:'Relancer : signé ou pas ?'};
const SRC={prepa:{t:'Vidéo prépa',c:'src-prepa'},ig:{t:'Instagram',c:'src-ig'},yt:{t:'YouTube',c:'src-yt'},bao:{t:'Bouche-à-oreille',c:'src-bao'}};
const STEPS=['Idée','Tournée','Montée','Publiée'];
const COL={nouveau:'var(--fg)',contacte:'var(--blue)',r1p:'var(--amber)',r1:'var(--amber)',r1f:'var(--amber)',r2p:'#ffab7a',r2c:'#ffab7a',r2:'#ffab7a',gagne:'var(--green)',suivi:'var(--violet)'};

// ---------- état ----------
const S={liens:[],prospects:[],notes:{},ig:[],dm:{},videos:[],clics:{},leadsBy:{},leads:[],athletes:[],ventes:[],agenda:[],reg:{},offres:[],scripts:[],user:null};
let route='dashboard', sheetId=null, filtre='all', wk=0, selDay=TODAY, dict=null;
const OBJ_DM=()=>+(S.reg.objectif_dm??30), OBJ=()=>+(S.reg.objectif_mois??3000);
const SERVICES=()=>S.reg.services||[];
const PLAGES=()=>(S.reg.plages||[]).map(p=>({...p,t:p.kind==='prosp'?'Prospection · '+OBJ_DM()+' DM':p.t,s:p.kind==='prosp'?'Instagram':p.kind==='reel'?'Studio':'Fiches en retard'}));

// ---------- accès base ----------
async function q(p){const {data,error}=await p;if(error){console.error(error);toast('Erreur base : '+(error.message||'?'));throw error}return data}
const T=t=>SB.from(t);
// qg-v61 : la base ne renvoie que 1 000 lignes par demande → on lit par paquets de 1 000 jusqu'au bout (le 19/12, les 70 comptes de la récolte étaient après la 1 000e ligne : « 0 compte à contacter »)
async function tout(mk){const P=1000;let all=[];for(let k=0;k<200000;k+=P){const d=await q(mk().range(k,k+P-1));all=all.concat(d||[]);if(!d||d.length<P)break}return all}
async function upd(table,id,patch,local){const de=table==='prospects'&&local&&patch.etape&&patch.etape!==local.etape?local.etape:null;await q(T(table).update(patch).eq('id',id));if(local)Object.assign(local,patch);if(de)T('etapes').insert({prospect_id:id,de,vers:patch.etape,jour:TODAY}).then(r=>{if(!r.error)(S.eh=S.eh||[]).push({prospect_id:id,de,vers:patch.etape,jour:TODAY})},()=>{})}
async function ins(table,row){const r=await q(T(table).insert(row).select().single());return r}
async function del(table,id){await q(T(table).delete().eq('id',id))}
// Deux écrans ouverts (qg-v49) : on n'envoie que ce qui a changé ; la base le fusionne avec ce que l'autre écran a déjà enregistré (fonction reg_patch)
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const isPrimArr=v=>Array.isArray(v)&&v.every(x=>x===null||typeof x!=='object');
async function setReg(cle,valeur){
  const old=S.reg[cle];
  if(isObj(valeur)&&(old===undefined||isObj(old))){
    const o=old||{},pose={},enleve=[];
    for(const k of Object.keys(valeur)){if(valeur[k]===undefined){if(k in o)enleve.push(k);continue}if(JSON.stringify(valeur[k])!==JSON.stringify(o[k]))pose[k]=valeur[k]}
    for(const k of Object.keys(o))if(!(k in valeur))enleve.push(k);
    if(!Object.keys(pose).length&&!enleve.length){S.reg[cle]=valeur;return}
    const {data,error}=await SB.rpc('reg_patch',{c:cle,pose,enleve});
    if(!error&&isObj(data)){S.reg[cle]=data;return}
    console.warn('reg_patch',error);
  }else if(isPrimArr(valeur)&&(old===undefined||isPrimArr(old))){
    const o=old||[],plus=valeur.filter(x=>!o.includes(x)),moins=o.filter(x=>!valeur.includes(x));
    const r=await T('reglages').select('valeur').eq('cle',cle);
    const cur=!r.error&&r.data&&r.data[0]&&isPrimArr(r.data[0].valeur)?r.data[0].valeur:o;
    valeur=[...cur.filter(x=>!moins.includes(x)),...plus.filter(x=>!cur.includes(x))];
  }
  await q(T('reglages').upsert({cle,valeur}));S.reg[cle]=valeur;
}

async function loadAll(){
  const [pr,no,ig,dm,vi,cl,le,at,ve,ag,re,of,ms,li,co,pf,rr,eh]=await Promise.all([
    tout(()=>T('prospects').select('*').order('created_at',{ascending:false}).order('id')),
    tout(()=>T('notes').select('*').order('created_at',{ascending:false}).order('id')),
    tout(()=>T('ig_comptes').select('*').order('created_at',{ascending:true}).order('id')),
    q(T('dm_jours').select('*')),
    q(T('videos').select('*').order('created_at',{ascending:true})),
    q(T('clics').select('slug,created_at').limit(20000)),
    q(T('leads').select('*').order('created_at',{ascending:false})),
    q(T('athletes').select('*').order('fin',{ascending:true})),
    q(T('ventes').select('*').order('date',{ascending:false})),
    q(T('agenda').select('*')),
    q(T('reglages').select('*').not('cle','in','(transfos,ig_profils,reels_refaire)')),   // les photos de transfos sont chargées à part (lourdes), les profils IG aussi
    q(T('offres').select('*').order('ordre')),
    q(T('messages_types').select('*').order('ordre')),
    T('liens').select('*').order('created_at').then(r=>r.error?[]:r.data||[]),
    T('contrats').select('id,prospect_id,created_at,signe_le,signe_nom,prix').order('created_at',{ascending:false}).then(r=>r.error?null:r.data||[]),
    T('reglages').select('valeur').eq('cle','ig_profils').then(r=>r.error||!r.data||!r.data[0]?{}:r.data[0].valeur||{}),
    lireReelsBase(),
    T('etapes').select('prospect_id,de,vers,jour').then(r=>r.error?[]:r.data||[],()=>[]),
  ]);
  S.eh=eh||[];S.liens=li;S.contrats=co||[];S.contratsOk=co!==null;S.prof=pf||{};
  S.prospects=pr; S.notes={}; no.forEach(n=>{(S.notes[n.prospect_id]=S.notes[n.prospect_id]||[]).push({d:n.created_at.slice(0,10),t:n.texte,id:n.id})});
  S.ig=ig; S.dm={}; dm.forEach(x=>S.dm[x.jour]=x.nb);
  S.videos=vi; S.clics={}; cl.forEach(c=>S.clics[c.slug]=(S.clics[c.slug]||0)+1);
  S.leads=le; S.leadsBy={}; le.forEach(l=>S.leadsBy[l.slug]=(S.leadsBy[l.slug]||0)+1);
  S.athletes=at; S.ventes=ve;
  // ancien « Contacté » sans lead magnet = encore au premier message (affichage seulement : la base change au prochain mouvement)
  S.prospects.forEach(p=>{if(p.etape==='contacte'&&!p.lm_envoye&&p.source!=='prepa')p.etape='nouveau'});
  S.agenda=ag.map(agMap);
  S.reg={}; re.forEach(r=>S.reg[r.cle]=r.valeur);
  S.offres=of; S.scripts=ms;
  await convertLeads();
}
// Un inscrit au lead magnet devient un prospect « Nouveau » avec le premier message à faire aujourd'hui.
async function convertLeads(){
  const todo=S.leads.filter(l=>!l.prospect_id);
  for(const l of todo){
    const nom=(l.email||'').split('@')[0].replace(/[._-]+/g,' ').trim()||(l.tel||'Inscrit');
    const p=await ins('prospects',{prenom:nom.charAt(0).toUpperCase()+nom.slice(1),tel:l.tel,email:l.email,source:'prepa',video_slug:l.slug,lm_envoye:l.created_at.slice(0,10),objectif:'',etape:'nouveau',montant:S.offres[0]?.prix||700,chance:BASE.nouveau,action:NEXT.nouveau,next_date:l.created_at.slice(0,10)});
    // on « réserve » l'inscrit : si un autre appareil l'a déjà converti entre-temps, on annule le doublon
    const claimed=await q(T('leads').update({prospect_id:p.id}).eq('id',l.id).is('prospect_id',null).select());
    if(!claimed.length){await del('prospects',p.id);continue}
    l.prospect_id=p.id;
    const n=await ins('notes',{prospect_id:p.id,texte:`Inscrit au lead magnet via « ${videoT(l.slug)} » (${l.tel||''} · ${l.email||''}).`});
    S.prospects.unshift(p); S.notes[p.id]=[{d:n.created_at.slice(0,10),t:n.texte,id:n.id}];
  }
}
const videoT=slug=>(S.videos.find(v=>v.slug===slug)||{}).titre||slug||'la vidéo';
const notesOf=p=>S.notes[p.id]||[];
const chance=p=>p.etape==='gagne'?100:p.etape==='perdu'?0:p.chance;
const FERME=['gagne','perdu','suivi'];
const open_=()=>S.prospects.filter(p=>!FERME.includes(p.etape));
// Follow-up : prospects mis de côté avec une date pour reprendre des nouvelles ; la situation = dernière note « Follow-up : … »
const suivis=()=>S.prospects.filter(p=>p.etape==='suivi').sort((a,b)=>(a.next_date||'9').localeCompare(b.next_date||'9'));
const situation=p=>{const n=notesOf(p).find(n=>/^Follow-up :/.test(n.t));return n?n.t.replace(/^Follow-up :\s*/,'').replace(/\s*·\s*à recontacter le [^·]*$/,'').replace(/^—$/,''):''};
// Relances : date de relance passée, OU contacté / R2 sans aucune nouvelle depuis 3 jours et SANS date de relance prévue (remonte tout seul)
const dernierJ=p=>{const n=notesOf(p)[0];return n?n.d:(p.created_at||'').slice(0,10)};
const muet=p=>['contacte','r1p','r1f','r2p','r2'].includes(p.etape)&&diff(dernierJ(p))<=-3&&!p.next_date;
const cleRel=p=>p.next_date&&diff(p.next_date)<=0?p.next_date:dernierJ(p);
const late=()=>[...open_().filter(p=>(p.next_date&&diff(p.next_date)<=0)||muet(p)),...suivis().filter(p=>p.next_date&&diff(p.next_date)<=0)].sort((a,b)=>cleRel(a).localeCompare(cleRel(b)));
const relLine=p=>{const m=muet(p);if(aConf(p))return `<div class="line"><span class="l"><button class="name" data-open="${p.id}" style="font-weight:500">${esc(p.prenom)}</button><small>${p.etape==='r1'?'R1':'R2'} prévu ${rel(rdvDe(p).d)} · il a eu lieu ?</small></span><span class="r quick"><button class="btn sm" data-cfait="${p.id}">Fait</button><button class="btn sm" data-clapin="${p.id}">Pas venu</button></span></div>`;return `<div class="line"><span class="l"><button class="name" data-open="${p.id}" style="font-weight:500">${esc(p.prenom)}</button><small>${esc(p.action||etapeT(p.etape))}</small></span><span class="r quick">${p.etape==='suivi'?'<span class="tag violet">à recontacter</span>':''}${m?`<span class="tag warn">sans nouvelle · ${-diff(dernierJ(p))} j</span><button class="btn sm" data-asfor="${p.id}">Assistant</button>`:`<span class="tag ${diff(p.next_date)<0?'bad':'warn'}">${rel(p.next_date)}</span>`}</span></div>`};
const dmToday=()=>S.dm[TODAY]||0;
// Objectif du jour = DM + relances faites (« Fait : … » ou « DM envoyé : … » noté dans une fiche)
const relFaites=j=>Object.values(S.notes).reduce((s,L)=>s+L.filter(n=>n.d===j&&/^(Fait :|DM envoyé :|Lead magnet envoyé)/.test(n.t)).length,0);
const faitJour=j=>(S.dm[j]||0)+relFaites(j);
const objJour=()=>OBJ_DM()+late().length+relFaites(TODAY);
const streak=()=>{let n=0;for(let i=1;i<400;i++){const k=iso(d(-i));if(faitJour(k)>=OBJ_DM())n++;else break}return n+((faitJour(TODAY)>=objJour())?1:0)};
const encMois=()=>S.ventes.filter(v=>v.date.slice(0,7)===TODAY.slice(0,7)).reduce((s,v)=>s+v.montant,0);
const caMois=(y,m)=>S.ventes.filter(v=>v.date.slice(0,7)===`${y}-${String(m+1).padStart(2,'0')}`).reduce((s,v)=>s+v.montant,0);
// Anciens athlètes payés tous les mois (les nouvelles offres restent en une fois). reglages.mensuels = { id athlète : { m: €/mois, j: jour du mois, m2: nouveau montant, d2: 'AAAA-MM' à partir duquel m2 s'applique, paye: ['AAAA-MM', …] } }
const MOIS=TODAY.slice(0,7);
const mensuels=()=>S.reg.mensuels||{};
// Paiement en plusieurs fois (qg-v41) : mensuels[id] = { plan:[montants], d0:'AAAA-MM' (1re échéance), j, mode, paye:[mois payés] } ; s'arrête tout seul quand tout est payé
const moisPlus=(mo,n)=>{const [y,m]=mo.split('-').map(Number);const t=y*12+m-1+n;return Math.floor(t/12)+'-'+String(t%12+1).padStart(2,'0')};
const moisEcart=(a,b)=>{const [y1,m1]=a.split('-').map(Number),[y2,m2]=b.split('-').map(Number);return (y2-y1)*12+m2-m1};
const planMois=x=>x.plan.map((_,i)=>moisPlus(x.d0,i));
const planNbPaye=x=>planMois(x).filter(mo=>(x.paye||[]).includes(mo)).length;
// Paiement reçu en partie (qg-v62) : mensuels[id].part = { 'AAAA-MM': { r: déjà reçu, le: 'AAAA-MM-JJ' date promise pour le reste } } ; le mois passe dans « paye » quand tout est reçu
const moisPaye=(x,mo)=>(x.paye||[]).includes(mo);
const partDe=(x,mo)=>(x.part||{})[mo]||null;
const recuPart=(x,mo)=>moisPaye(x,mo)?0:+((partDe(x,mo)||{}).r||0);
const jourEch=(x,mo)=>{const p=partDe(x,mo);return p&&p.le&&!moisPaye(x,mo)?p.le:mo+'-'+String(Math.min(28,Math.max(1,+x.j||1))).padStart(2,'0')};
const resteMois=(x,mo)=>Math.max(0,Math.round((montantMois(x,mo)-recuPart(x,mo))*100)/100);
const planReste=x=>planMois(x).reduce((s,mo)=>s+(moisPaye(x,mo)?0:resteMois(x,mo)),0);
const planDe=a=>{const x=a&&mensuels()[a.id];return x&&x.plan&&x.plan.length?x:null};
const mensuelDe=a=>{const x=a&&mensuels()[a.id];if(!x)return null;if(x.plan)return x.plan.length&&planReste(x)>0?x:null;return +x.m>0?x:null};
const montantMois=(x,mo)=>{if(x.plan){const i=moisEcart(x.d0,mo);return i>=0&&i<x.plan.length?+x.plan[i]:0}return x.m2&&x.d2&&mo>=x.d2?+x.m2:+x.m};
// échéance à afficher : la 1re pas encore payée jusqu'à ce mois-ci, sinon celle de ce mois (payée), sinon la prochaine
function echeance(x){
  if(!x.plan){const v=Object.keys(x.part||{}).filter(mo=>mo<MOIS&&!moisPaye(x,mo)).sort()[0],mo=v||MOIS,ok=moisPaye(x,mo);return {mo,m:ok?montantMois(x,mo):resteMois(x,mo),r:recuPart(x,mo),paye:ok,dt:jourEch(x,mo)}}
  const L=echPlan(x),U=L.filter(e=>!e.paye).sort((p,q)=>p.dt.localeCompare(q.dt));
  return U.find(e=>e.dt.slice(0,7)<=MOIS)||L.find(e=>e.mo===MOIS&&e.paye)||U[0]||null;
}
const echPlan=x=>planMois(x).map((mo,i)=>{const ok=moisPaye(x,mo);return {mo,n:i+1,paye:ok,m:ok?+x.plan[i]:resteMois(x,mo),r:recuPart(x,mo),dt:jourEch(x,mo)}});
// toutes les échéances d'un athlète, avec leurs dates : le plan entier, ou (payé au mois) ce mois-ci et les deux suivants
function echeancesDe(a){
  const x=planDe(a)||mensuelDe(a);if(!x)return [];
  if(x.plan)return echPlan(x);
  const fin=a.fin?a.fin.slice(0,7):null,ms=[0,1,2].map(i=>moisPlus(MOIS,i)).filter(mo=>!fin||mo<=fin);
  return Object.keys(x.part||{}).filter(mo=>mo<MOIS&&!moisPaye(x,mo)).sort().concat(ms).map(mo=>{const ok=moisPaye(x,mo);return {mo,paye:ok,m:ok?montantMois(x,mo):resteMois(x,mo),r:recuPart(x,mo),dt:jourEch(x,mo)}});
}
function echHTML(a){
  const L=echeancesDe(a);
  if(!L.length){const V=ventesAth(a).sort((p,q)=>q.date.localeCompare(p.date)).slice(0,1);return V.length?`<span class="echs"><span class="ech ok"><b>${fmtS(V[0].date)}</b>✓ ${eur(V[0].montant)}</span></span>`:''}
  return `<span class="echs">${L.map(e=>{const k=diff(e.dt),c=e.paye?'ok':k<0?'late':k<=3?'near':'';return `<span class="ech ${c}" title="${e.paye?'Reçu':k<0?'En retard de '+(-k)+' j':'À recevoir '+rel(e.dt)}${e.n?' · paiement '+e.n+'/'+L.length:''}"><b>${fmtS(e.dt)}</b>${e.paye?'✓ ':''}${eur(e.m)}${e.r?`<small>${eur(e.r)} déjà reçus</small>`:''}</span>`}).join('')}</span>`;
}
// découpe un total en n paiements presque égaux (700 en 3 → 233, 234, 233)
const decoupe=(tot,n)=>{const b=Math.floor(tot/n),r=tot-b*n,o=Array(n).fill(b);for(let k=0;k<r;k++)o[(Math.floor(n/2)+k)%n]++;return o};
const lireMontants=t=>(t||'').split(/[;,+\s]+/).map(v=>+v).filter(v=>v>0);
const nomMois=mo=>new Date(mo+'-15T12:00:00').toLocaleDateString('fr-FR',{month:'long'});
// Mensualités du mois en cours : payée, à venir, ou en retard
const duMois=()=>S.athletes.map(a=>{const x=mensuelDe(a);if(!x)return null;const e=echeance(x);return e?{a,x,...e}:null}).filter(Boolean).sort((p,q)=>p.dt.localeCompare(q.dt));
const totMensuel=()=>S.athletes.reduce((s,a)=>{const x=mensuelDe(a);return s+(x&&!x.plan?montantMois(x,MOIS):0)},0); // seulement ceux payés au mois sans fin (pas les paiements en plusieurs fois)
// Argent signé pas encore encaissé, mois par mois (6 mois) : paiements en plusieurs fois non reçus + payés au mois (sans date de fin) pas encore reçus
const NB_PREV=6;
// montant vraiment reçu pour une échéance (si la vente existe), sinon le montant prévu
const recuVente=(a,f,def)=>{const L=S.ventes.filter(v=>(v.prenom||'').toLowerCase()===(a.prenom||'').toLowerCase()&&f(v.offre||''));return L.length?L.reduce((s,v)=>s+(+v.montant||0),0):def};
function aEncaisser(){const ms=Array.from({length:NB_PREV},(_,i)=>moisPlus(MOIS,i)),V=ms.map(()=>0),R=ms.map(()=>0),Q=ms.map(()=>[]);let retard=0;const qR=[];
  S.athletes.forEach(a=>{const x=planDe(a)||mensuelDe(a);if(!x)return;const fin=a.fin?a.fin.slice(0,7):null,pn=prenom(a.prenom);
    const met=(mo,m,ok,t,r)=>{const k=ms.indexOf(mo);if(k<0||!m)return;V[k]+=m;if(ok)R[k]+=m;Q[k].push({p:pn,m,ok,r:r||'',t})};
    // une échéance : reçue, ou l'acompte déjà reçu (dans son mois) + le reste (dans le mois de la date promise ; en retard = compté ce mois-ci)
    const une=(mo,t,recu,tard)=>{if(moisPaye(x,mo))return met(mo,recu(montantMois(x,mo)),true,t);const r=recuPart(x,mo),m=resteMois(x,mo),q=jourEch(x,mo).slice(0,7),late=tard&&q<MOIS;met(mo,r,true,t+' · acompte');if(late){retard+=m;qR.push(pn)}met(late?MOIS:q,m,false,t+(r?' · le reste':''),late?q:'')};
    if(x.plan)planMois(x).forEach((mo,i)=>une(mo,`paiement ${i+1}/${x.plan.length}`,m=>recuVente(a,o=>o.startsWith(`Paiement ${i+1}/`),m),true));
    else Object.keys(x.part||{}).filter(mo=>mo<MOIS&&!moisPaye(x,mo)).concat(ms.filter(mo=>!fin||mo<=fin)).forEach(mo=>une(mo,'payé au mois',m=>recuVente(a,o=>o==='Mensualité · '+nomMois(mo)||o==='Mensualité · '+nomMois(mo)+' · acompte',m),true))});
  const tot=V.reduce((a,b)=>a+b,0),rec=R.reduce((a,b)=>a+b,0);return {ms,V,R,Q,tot,rec,reste:tot-rec,retard,qR:[...new Set(qR)]}}
function aEncaisserBlock(){const E=aEncaisser(),mx=Math.max(1,...E.V);
  const led=E.V.map((v,i)=>{const n=v?Math.max(1,Math.round(v/mx*14)):0,nr=E.R[i]?Math.min(n,Math.max(1,Math.round(E.R[i]/mx*14))):0;return `<div class="col ${i===0?'cur':''} ${E.ms[i]===sgSel?'sel':''}" data-signmo="${E.ms[i]}" role="button" tabindex="0" aria-label="Détail de ${nomMois(E.ms[i])} : ${eur(v)}" title="${nomMois(E.ms[i])} : ${eur(v)}${E.R[i]?' dont '+eur(E.R[i])+' reçus':''}">${Array.from({length:14},(_,s)=>`<i class="seg ${s<nr?'on rc':s<n?'on':''}" style="animation-delay:${(i*14+s)*6}ms"></i>`).join('')}</div>`}).join('');
  return `<div class="bh" style="margin-top:26px"><h2>Argent signé · prévu par mois</h2><span class="right"><span class="badge plain">${NB_PREV} mois</span></span></div>
      <div class="bignum">${num(E.tot,' €')}</div><p style="margin:4px 0 0;font-size:13px;color:var(--muted)">${E.tot?`signé d'ici ${nomMois(E.ms[NB_PREV-1])} · <span style="color:var(--green)">${eur(E.rec)} déjà reçu${E.rec>1?'s':''}</span> · ${eur(E.reste)} à recevoir${E.retard?` · <span style="color:var(--red)">${eur(E.retard)} en retard (${E.qR.map(esc).join(', ')})</span>`:''}`:'Rien à encaisser : tout ce qui est signé est payé.'}</p>
      ${E.tot?`<div class="led sign">${led}</div><div class="ledx">${E.ms.map((mo,i)=>`<span class="${i===0?'cur':''} ${mo===sgSel?'sel':''}" data-signmo="${mo}">${new Date(mo+'-15T12:00:00').toLocaleDateString('fr-FR',{month:'short'}).replace(/\.$/,'')}</span>`).join('')}</div><div class="ledv">${E.V.map((v,i)=>`<span class="${i===0?'cur':''} ${E.ms[i]===sgSel?'sel':''}" data-signmo="${E.ms[i]}">${v?num(v):'–'}</span>`).join('')}</div>`:''}
      ${E.tot?`<div class="mdet" id="sg-det">${sgDet(sgSel,E)}</div>`:''}`}
function mensuelsBlock(seulDus){
  const L=duMois().filter(d=>!seulDus||(!d.paye&&diff(d.dt)<=3));
  if(!L.length)return seulDus?'':'<p class="empty">Aucun paiement en plusieurs fois ni athlète payé au mois.</p>';
  return `<div class="lines">${L.map(d=>`<div class="line"><span class="l">${esc(d.a.prenom)}<small>${eur(d.m)}${d.x.plan?` · paiement ${d.n}/${d.x.plan.length}`:''} · ${d.paye?nomMois(d.mo):'le '+fmtS(d.dt)}${d.r?` · ${eur(d.r)} déjà reçus`:''}${d.x.plan?(()=>{const k=d.paye?d.n:d.n;const nx=k<d.x.plan.length?d.x.plan[k]:0;return d.paye&&nx?` · puis ${eur(nx)} en ${nomMois(moisPlus(d.x.d0,k))}`:` · reste ${eur(planReste(d.x))} en tout`})():''}${d.x.m2&&d.x.d2>MOIS?` · puis ${eur(d.x.m2)} dès ${nomMois(d.x.d2)}`:''}</small></span><span class="r quick">${d.paye?'<span class="tag up">Reçu</span>':`<span class="tag ${diff(d.dt)<0?'bad':diff(d.dt)<=3?'warn':'neutral'}">${diff(d.dt)<0?'en retard':rel(d.dt)}</span><button class="btn sm primary" data-recu="${d.a.id}" data-mo="${d.mo}">Reçu</button>`}</span></div>`).join('')}</div>`;
}
// Détail d'un mois (qg-v44) : ventes reçues (CA) ou argent signé à venir
const moisLong=mo=>{const t=new Date(mo+'-15T12:00:00').toLocaleDateString('fr-FR',{month:'long',year:'numeric'});return t.charAt(0).toUpperCase()+t.slice(1)};
let caSel=MOIS,sgSel=MOIS;
function caDet(mo){const L=S.ventes.filter(v=>(v.date||'').slice(0,7)===mo).sort((p,q)=>p.date.localeCompare(q.date)),tot=L.reduce((s,v)=>s+(+v.montant||0),0),av=moisPlus(mo,-1),tav=S.ventes.filter(v=>(v.date||'').slice(0,7)===av).reduce((s,v)=>s+(+v.montant||0),0),d=tot-tav;
  return `<div class="mdh"><b>${moisLong(mo)}</b><span>${eur(tot)} reçu${L.length?` · ${L.length} paiement${L.length>1?'s':''}`:''}${tav||tot?` · <em style="color:${d>=0?'var(--green)':'var(--red)'}">${d>=0?'+':'−'}${eur(Math.abs(d))}</em> vs ${nomMois(av)}`:''}</span></div>
  ${L.length?`<div class="lines">${L.map(v=>`<div class="line"><span class="l">${esc((v.prenom||'Sans nom').replace(/^./,c=>c.toUpperCase()))}<small>${[fmtS(v.date),v.offre,v.mode].filter(Boolean).map(esc).join(' · ')}</small></span><span class="r num">${eur(v.montant)}</span></div>`).join('')}</div>`:'<p class="empty">Aucun paiement reçu ce mois-là.</p>'}`}
function sgDet(mo,E){E=E||aEncaisser();const k=E.ms.indexOf(mo);if(k<0)return '';const L=E.Q[k].slice().sort((p,q)=>(p.ok-q.ok)||(q.m-p.m));
  return `<div class="mdh"><b>${moisLong(mo)}</b><span>${eur(E.V[k])} prévus${E.R[k]?` · <em style="color:var(--green)">${eur(E.R[k])} reçus</em>`:''} · ${eur(E.V[k]-E.R[k])} à recevoir</span></div>
  ${L.length?`<div class="lines">${L.map(q=>`<div class="line"><span class="l">${esc(q.p.replace(/^./,c=>c.toUpperCase()))}<small${q.r?' style="color:var(--red)"':''}>${q.r?`en retard · prévu en ${nomMois(q.r)}`:esc(q.t||'')}</small></span><span class="r quick">${q.ok?'<span class="tag up">reçu</span>':''}<span class="num">${eur(q.m)}</span></span></div>`).join('')}</div>`:'<p class="empty">Rien de prévu ce mois-là.</p>'}`}
function choisirMois(c){const ca=!!c.dataset.camo,mo=ca?c.dataset.camo:c.dataset.signmo;if(ca)caSel=mo;else sgSel=mo;const box=$(ca?'ca-det':'sg-det');if(box)box.innerHTML=ca?caDet(mo):sgDet(mo);document.querySelectorAll(ca?'[data-camo]':'[data-signmo]').forEach(x=>x.classList.toggle('sel',(ca?x.dataset.camo:x.dataset.signmo)===mo))}
document.addEventListener('click',e=>{const c=e.target.closest('[data-camo],[data-signmo]');if(c)choisirMois(c)});
document.addEventListener('keydown',e=>{if(e.key!=='Enter'&&e.key!==' ')return;const c=e.target.closest&&e.target.closest('[data-camo],[data-signmo]');if(!c)return;e.preventDefault();choisirMois(c)});
const hist12=()=>{const out=[];for(let i=11;i>=0;i--){const x=new Date(T0.getFullYear(),T0.getMonth()-i,1);out.push({m:x.toLocaleDateString('fr-FR',{month:'short'}).replace('.',''),mo:x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0'),v:caMois(x.getFullYear(),x.getMonth())})}return out};
const dayEv=dIso=>qgDay(dIso).concat(ggDay(dIso)).sort((a,b)=>(a.h||'').localeCompare(b.h||''));
const propos=dIso=>{if(diff(dIso)<0||new Date(dIso+'T12:00:00').getDay()===0)return[];const evs=dayEv(dIso);return PLAGES().filter(pl=>!evs.some(e=>e.kind===pl.kind)&&!evs.some(e=>e.h&&e.e&&e.h<pl.e&&e.e>pl.h))};
const fill=(s,p)=>String(s).replace(/\{prénom\}/g,p?prenom(p.prenom):'').replace(/\{vidéo\}/g,p&&p.video_slug?videoT(p.video_slug):'la vidéo');
const actOf=p=>{const w=Array(12).fill(0);notesOf(p).forEach(n=>{const k=11-Math.floor(-diff(n.d)/7);if(k>=0&&k<12)w[k]++});return w};
const slots=()=>{const out=[];for(let i=1;i<=6&&out.length<3;i++){const dd=iso(d(i));const dow=new Date(dd+'T12:00:00').getDay();if(dow===0)continue;for(const h of ['12:30','18:00','19:00']){const e=plus(h,30);if(!dayEv(dd).some(x=>x.h&&x.e&&x.h<e&&x.e>h)){out.push({d:dd,h});break}}}return out};

// ---------- icônes ----------
const ICON={
  dash:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="11" width="8" height="10" rx="1.5"/><rect x="3" y="14" width="8" height="7" rx="1.5"/></svg>',
  prosp:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-4-1L3 20l1.3-4A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z"/></svg>',
  crm:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 5h18l-7 8v6l-4 2v-8z"/></svg>',
  links:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/></svg>',
  ath:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12h3M19 12h3M5 8v8M19 8v8M8 6v12M16 6v12M8 12h8"/></svg>',
  sales:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2"/></svg>',
  agenda:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  settings:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
  reel:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 9.5l4 2.5-4 2.5z"/></svg>',
  mic:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/></svg>',
  wa:'<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 12 12 0 0 0 4.6 4.1c1.7.7 2.4.8 3.2.7a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg>',
  ig:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
  out:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 17l5-5-5-5M15 12H3M21 3v18"/></svg>',
};
const VIEWS=[{k:'dashboard',t:'Tableau de bord',i:'dash'},{k:'crm',t:'Prospects',i:'crm'},{k:'prospection',t:'Prospection IG',i:'prosp'},{k:'reels',t:'Réels à refaire',i:'reel'},{k:'videos',t:'Vidéos & liens',i:'links'},{k:'athletes',t:'Athlètes',i:'ath'},{k:'ventes',t:'Ventes',i:'sales'},{k:'agenda',t:'Agenda',i:'agenda'}];
const TABS={dashboard:'Accueil',crm:'Prospects',prospection:'Insta',reels:'Réels',videos:'Vidéos',agenda:'Agenda'};
const TITLES={dashboard:'Tableau de bord',prospection:'Prospection Instagram',crm:'Prospects',videos:'Vidéos & liens',athletes:'Athlètes',ventes:'Ventes',agenda:'Agenda',reglages:'Réglages',reels:'Réels à refaire'};

// ---------- petits rendus ----------
const sparkSVG=(arr,cls)=>{const w=64,h=18,mx=Math.max(...arr,1);return `<svg class="${cls||'spark'}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">${arr.map((v,i)=>`<rect x="${i*(w/arr.length)+1}" y="${h-v/mx*h}" width="${w/arr.length-2}" height="${v/mx*h}" rx="1" fill="${i===arr.length-1?'var(--green)':'var(--green-dim)'}"/>`).join('')}</svg>`};
const chanceHTML=c=>{const col=c>=70?'var(--green)':c>=40?'var(--amber)':'var(--red)';return `<span class="chance"><span class="segs" style="--c:${col}">${Array.from({length:12},(_,i)=>`<i class="${i<Math.round(c/100*12)?'on':''}"></i>`).join('')}</span><span class="num">${c} %</span></span>`};
const srcPill=p=>SRC[p.source]?`<span class="pill ${SRC[p.source].c}">${SRC[p.source].t}</span>`:'';
const stPill=k=>`<span class="pill st-${k}">${etapeT(k)}</span>`;
const tempTag=p=>(p.lm_envoye||p.source==='prepa'?'<span class="tag neutral">LM envoyé</span>':'')+(p.vid_envoyee?'<span class="tag neutral">vidéo d\'offre</span>':'')+(p.offre_prete?'<span class="tag up">offre prête</span>':['r2p','r2c'].includes(p.etape)?'<span class="tag warn">offre à préparer</span>':'')+(p.recap_envoye&&p.etape!=='gagne'?'<span class="tag warn">récap envoyé</span>':'');
const lastC=p=>{const n=notesOf(p)[0];return n?rel(n.d):'—'};
// dernière chose faite, lisible dans la liste : « hier · Vocal envoyé pour caler le R1 »
const lastFait=p=>{const n=notesOf(p).find(x=>/^(Fait :|Lead magnet envoyé|DM envoyé :|Vidéo d'offre|Récap)/i.test(x.t));if(!n)return '';const t=n.t.replace(/^Fait : /,'').split(/\. Prochaine étape/)[0].replace(/\.$/,'');return rel(n.d)+' · '+t};
const offreCell=p=>p.offre_prete||p.etape==='gagne'?eur(p.montant):'<span style="color:var(--dim)">à définir</span>';
const avc=p=>({prepa:'g',ig:'n',yt:'a',bao:'b'})[p.source]||'n';
const num=(v,suf='')=>`<span class="big num" data-count="${v}" data-suf="${suf}">${(+v||0).toLocaleString('fr-FR')}${suf}</span>`;
const countUp=()=>{if(reduced)return;document.querySelectorAll('[data-count]').forEach(el=>{const end=+el.dataset.count,suf=el.dataset.suf||'',t0=performance.now(),dur=600;const step=t=>{const k=Math.min(1,(t-t0)/dur),e=1-Math.pow(1-k,3);el.textContent=Math.round(end*e).toLocaleString('fr-FR')+suf;if(k<1)requestAnimationFrame(step)};requestAnimationFrame(step)})};
const wa=(tel,msg)=>{const t=String(tel||'').replace(/\D/g,'');const n=t.startsWith('0')?'33'+t.slice(1):t;return `https://wa.me/${n}?text=${encodeURIComponent(msg)}`};
const igUrl=h=>'https://instagram.com/'+String(h||'').replace('@','');

function nav(tab){
  const n=late().length;
  if(tab)return Object.keys(TABS).map(k=>{const v=VIEWS.find(x=>x.k===k);return `<a href="#${k}" ${route===k?'aria-current="page"':''}>${ICON[v.i]}<span>${TABS[k]}</span>${k==='crm'&&n?`<span class="n">${n}</span>`:''}</a>`}).join('');
  const counts={reels:RLN().todo,prospection:S.ig.filter(x=>!x.fait).length,crm:open_().length,athletes:S.athletes.length,agenda:S.agenda.filter(e=>diff(e.d)>=0&&diff(e.d)<7).length};
  return VIEWS.map(v=>`<a href="#${v.k}" ${route===v.k?'aria-current="page"':''}>${ICON[v.i]}<span>${v.t}</span>${v.k==='crm'&&n?`<span class="n alert">${n}</span>`:counts[v.k]?`<span class="n">${counts[v.k]}</span>`:''}</a>`).join('')+
  `<div class="sec">Réglages</div><a href="#reglages" ${route==='reglages'?'aria-current="page"':''}>${ICON.settings}<span>Objectif, offres, messages</span></a>`;
}
function topbar(title){
  return `<img class="mlogo" src="logo.png" alt=""><h1>${title}</h1><span class="spacer"></span><a class="ic" href="#reglages" aria-label="Réglages">${ICON.settings}</a><button class="ic" data-logout aria-label="Se déconnecter" title="Se déconnecter">${ICON.out}</button><span class="me"><span class="av">${ini(S.user||'C')}</span><span>${esc(prenom(S.user||'Coach'))}</span></span>`;
}
function todayBlock(){
  const rf=relFaites(TODAY),dmPct=Math.min(100,Math.round(faitJour(TODAY)/objJour()*100)),todo=late(),st=streak();
  return `<div class="today"><svg class="ring" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.5" fill="none" stroke="#1c1c22" stroke-width="3"/><circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--red)" stroke-width="3" stroke-linecap="round" stroke-dasharray="${dmPct*0.974} 100" transform="rotate(-90 18 18)"/><text x="18" y="21.5" text-anchor="middle" font-size="9" font-weight="600" fill="var(--fg)">${dmPct}%</text></svg>
    <div><b class="big num">${faitJour(TODAY)} / ${objJour()}</b><small>${dmToday()} DM sur ${OBJ_DM()} · ${rf} relance${rf>1?'s':''} sur ${rf+todo.length}</small><div class="streak"><img src="logo.png" alt="">${st?st+' jour'+(st>1?'s':'')+" d'affilée à l'objectif":"la série commence aujourd'hui"}</div></div>
    <div style="flex:1 1 140px;min-width:0;display:flex;flex-direction:column;gap:4px"><div class="line" style="padding:0;border:0"><span class="l">Relances en retard</span><span class="r num" style="color:${todo.length?'var(--red)':'var(--muted)'}">${todo.length}</span></div><div class="line" style="padding:0;border:0"><span class="l">R1 / R2 cette semaine</span><span class="r num">${S.agenda.filter(e=>e.k==='meet'&&diff(e.d)>=0&&diff(e.d)<7).length}</span></div><div class="line" style="padding:0;border:0"><span class="l">Comptes à contacter</span><span class="r num">${S.ig.filter(x=>!x.fait).length}</span></div></div></div>`;
}

// ---------- Ma semaine (du dimanche au samedi) ----------
// Premiers messages = comptes cochés dans Prospection IG (dm_jours) ; messages aux prospects du CRM = notes « Fait / DM envoyé / Lead magnet… » ;
// lead magnets = date lm_envoye (hors inscrits tout seuls via /prepa) ; R1 / R2 calés = note « R1 calé » ou passage à l'étape, comptés le jour où c'est calé.
let SEM=0,WKQ_OPEN=false;
document.addEventListener('toggle',e=>{if(e.target.matches&&e.target.matches('details[data-wkq]'))WKQ_OPEN=e.target.open},true);
const debSem=k=>{const x=new Date(TODAY+'T12:00:00');x.setDate(x.getDate()-x.getDay()+7*k);return x};
const joursSem=k=>{const a=debSem(k);return Array.from({length:7},(_,i)=>{const x=new Date(a);x.setDate(a.getDate()+i);return iso(x)})};
const RE_MSG=/^(Fait :|DM envoyé :|Lead magnet envoyé|Vidéo d'offre envoyée|Lien (de paiement )?Stripe|Lien Stripe|Récap|R[12] calé)/;
const RE_R=r=>new RegExp(`^${r} calé|→ « ${r} ·`);
function semStats(k,n){
  const J=joursSem(k).slice(0,n||7),inJ=x=>!!x&&J.includes(x.slice(0,10)),P=id=>S.prospects.find(p=>p.id===id);
  const froids=J.reduce((s,j)=>s+(S.dm[j]||0),0);
  const viaIG=new Set(S.ig.filter(x=>x.fait&&inJ(x.fait_le)&&x.prospect_id).map(x=>x.prospect_id));
  const ids=re=>Object.entries(S.notes).filter(([id,L])=>P(id)&&L.some(n=>J.includes(n.d)&&re.test(n.t))).map(([id])=>P(id));
  const crm=ids(RE_MSG);
  const lm=S.prospects.filter(p=>inJ(p.lm_envoye)&&p.source!=='prepa');
  const ins=S.prospects.filter(p=>p.source==='prepa'&&inJ(p.created_at));
  return {J,froids,crm,pers:froids+crm.filter(p=>!viaIG.has(p.id)).length,lm,ins,r1:ids(RE_R('R1')),r2:ids(RE_R('R2'))};
}
function semBlock(){
  const s=semStats(SEM),o=semStats(SEM-1),J=joursSem(SEM),nj=new Date(TODAY+'T12:00:00').getDay()+1,oc=SEM===0&&nj<7?semStats(-1,nj):null;
  const lab=SEM===0?'Cette semaine':SEM===-1?'Semaine dernière':'Il y a '+(-SEM)+' semaines';
  // semaine en cours : on compare à la semaine dernière AU MÊME JOUR (sinon tout est rouge le dimanche)
  const cmp=(a,b,c)=>{const r=c==null?b:c,n=a-r;return `<span class="sub">${SEM===0?(c==null?'sem. dernière':'sem. dernière à ce jour'):'semaine d\'avant'} : ${r}${n?` <b class="${n>0?'up':'bad'}">${n>0?'+':''}${n}</b>`:''}${c==null?'':` · ${b} au total`}</span>`};
  const jours=k=>`<span class="wkd">${J.map(j=>{const n=S.dm[j]||0;return `<i title="${fmtJ(j)} · ${n}" class="${j===TODAY?'cur':''}${j>TODAY?' fut':''}"><b style="height:${Math.min(100,n/Math.max(1,OBJ_DM())*100)}%"></b></i>`}).join('')}</span>`;
  const noms=L=>L.length?L.map(p=>`<button class="name" data-open="${p.id}">${esc(prenom(p.prenom))}</button>`).join(', '):'<span style="color:var(--dim)">personne</span>';
  const C2=f=>oc?f(oc):null;
  const K=[
    ['Personnes contactées',s.pers,o.pers,C2(x=>x.pers),`${s.froids} en premier message · ${s.crm.length} dans le CRM`],
    ['Premiers messages',s.froids,o.froids,C2(x=>x.froids),jours()],
    ['Lead magnets envoyés',s.lm.length,o.lm.length,C2(x=>x.lm.length),s.ins.length?`+ ${s.ins.length} inscrit${s.ins.length>1?'s':''} tout seul${s.ins.length>1?'s':''} via tes vidéos`:''],
    ['R1 calés',s.r1.length,o.r1.length,C2(x=>x.r1.length),''],
    ['R2 calés',s.r2.length,o.r2.length,C2(x=>x.r2.length),''],
  ];
  return `<section class="block wkb"><div class="bh"><h2>Ma semaine</h2><span class="sub">${fmtJ(J[0])} ${fmtS(J[0]).replace(/^\d+ /,'')} → ${fmtJ(J[6])} ${fmtS(J[6]).replace(/^\d+ /,'')}</span><span class="right"><button class="btn sm" data-sem="-1" aria-label="Semaine précédente">‹</button><span class="badge plain">${lab}</span><button class="btn sm" data-sem="1" aria-label="Semaine suivante" ${SEM>=0?'disabled':''}>›</button></span></div>
    <div class="wk">${K.map(([l,v,b,c,x])=>`<div class="kpi"><span class="lab">${l}</span><span class="val num">${v}</span>${cmp(v,b,c)}${x?`<span class="sub">${x}</span>`:''}</div>`).join('')}</div>
    <details class="plus wkq" data-wkq ${WKQ_OPEN?'open':''}><summary><span class="o">Voir qui</span><span class="c">Réduire</span></summary><div class="lines">
      <div class="line"><span class="l">Messages dans le CRM</span><span class="r">${noms(s.crm)}</span></div>
      <div class="line"><span class="l">Lead magnets</span><span class="r">${noms(s.lm)}</span></div>
      <div class="line"><span class="l">R1 calés</span><span class="r">${noms(s.r1)}</span></div>
      <div class="line"><span class="l">R2 calés</span><span class="r">${noms(s.r2)}</span></div>
    </div></details></section>`;
}

// ---------- vues ----------
// « À relancer » : les 3 plus urgents visibles, le reste dans un déroulant (sinon un grand vide à gauche)
const REL_N=3;let REL_OPEN=false;
document.addEventListener('toggle',e=>{if(e.target.matches&&e.target.matches('details[data-rel]'))REL_OPEN=e.target.open},true);
function vDash(){
  const enc=encMois(), pct=Math.min(100,Math.round(enc/OBJ()*100));
  const pipe=S.prospects.filter(p=>R1R2.includes(p.etape)), pipeV=pipe.reduce((s,p)=>s+p.montant,0);
  const g=S.prospects.filter(p=>p.etape==='gagne').length,l=S.prospects.filter(p=>p.etape==='perdu').length;
  const leads7=S.prospects.filter(p=>diff(p.created_at.slice(0,10))>=-7).length;
  const todo=late(), H=hist12(), vals=H.map(x=>x.v), mx=Math.max(OBJ()*1.2,...vals,1);
  const objSeg=Math.max(1,Math.round(OBJ()/mx*14));
  const led=vals.map((v,i)=>{const n=v>0?Math.max(1,Math.round(v/mx*14)):0;return `<div class="col ${i===11?'cur':''} ${H[i].mo===caSel?'sel':''}" data-camo="${H[i].mo}" role="button" tabindex="0" aria-label="Détail de ${nomMois(H[i].mo)} : ${eur(v)}" title="${nomMois(H[i].mo)} : ${eur(v)}">${Array.from({length:14},(_,s)=>`<i class="seg ${s<n?'on':''} ${s===objSeg-1?'obj':''}" style="animation-delay:${(i*14+s)*4}ms"></i>`).join('')}</div>`}).join('');
  const srcs=Object.keys(SRC).map(k=>({k,n:S.prospects.filter(p=>p.source===k).length,w:S.prospects.filter(p=>p.source===k&&p.etape==='gagne').length})).sort((a,b)=>b.n-a.n);
  const smax=Math.max(1,...srcs.map(s=>s.n));
  const renouv=S.athletes.filter(a=>a.fin&&diff(a.fin)<=14).sort((a,b)=>a.fin.localeCompare(b.fin));
  const lignes=[...open_()].sort((a,b)=>(chance(b)*b.montant)-(chance(a)*a.montant)).slice(0,6);
  const pub=S.videos.filter(v=>v.statut===4&&!isReel(v)).map(v=>({...v,ins:S.leadsBy[v.slug]||0,clics:S.clics[v.slug]||0})).sort((a,b)=>b.ins-a.ins).slice(0,3);
  const nR2=S.prospects.filter(p=>['r2p','r2c'].includes(p.etape)&&!p.offre_prete).length;
  const wS=fenetre('semaine',0),cS=compteur(),CT=closingTout(),RS=repSources();
  return `
  <div class="kpis">
    <div class="kpi"><span class="lab">${ICON.sales}Encaissé ce mois<span class="tag up">${pct} %</span></span><span class="val">${num(enc,' €')}${sparkSVG(vals.slice(-8))}</span><span class="sub">objectif ${eur(OBJ())}${(()=>{const E=aEncaisser(),r=E.V[0]-E.R[0];return r?' · reste '+eur(r)+' à recevoir ce mois':''})()}</span></div>
    <div class="kpi"><span class="lab">${ICON.crm}Rendez-vous en cours${nR2?`<span class="tag neutral">${nR2} offre${nR2>1?'s':''} à préparer</span>`:''}</span><span class="val">${num(pipe.length)}</span><span class="sub">${pipe.filter(p=>['r1','r1f'].includes(p.etape)).length} en R1 · ${pipe.filter(p=>!['r1','r1f'].includes(p.etape)).length} en R2${pipeV?' · '+eur(pipeV)+' si tous signent':''}</span></div>
    <div class="kpi"><span class="lab">${ICON.links}Cette semaine<span class="tag neutral">messages envoyés</span></span><span class="val">${num(dmSur(wS))}</span><span class="sub">${cS.n('nouveau',wS)} réponse${cS.n('nouveau',wS)>1?'s':''} · ${cS.n('r1',wS)} R1 calé${cS.n('r1',wS)>1?'s':''}</span></div>
    <div class="kpi"><span class="lab">${ICON.prosp}Relances en retard<span class="tag ${todo.length?'bad':'up'}">${todo.length?'à faire':'à jour'}</span></span><span class="val">${num(todo.length)}</span><span class="sub">closing ${pc(CT.sig,CT.r2f)} · ${CT.sig} signé${CT.sig>1?'s':''} sur ${CT.r2f} R2 faits</span></div>
  </div>
  <div class="split">
    <section class="block"><div class="bh"><h2>Chiffre d'affaires</h2><span class="right"><span class="badge plain">12 mois</span></span></div>
      <div class="bignum">${num(vals.reduce((a,b)=>a+b,0),' €')}</div>
      <div class="led">${led}</div><div class="ledx">${H.map((x,i)=>`<span class="${i===11?'cur':''} ${x.mo===caSel?'sel':''}" data-camo="${x.mo}">${x.m}</span>`).join('')}</div><div class="ledv">${H.map((x,i)=>`<span class="${i===11?'cur':''} ${x.mo===caSel?'sel':''}" data-camo="${x.mo}">${x.v?num(x.v):'–'}</span>`).join('')}</div><div class="mdet" id="ca-det">${caDet(caSel)}</div>
      ${aEncaisserBlock()}
    </section>
    <section class="block"><div class="bh"><h2>D'où viennent les prospects</h2><span class="right sub">${S.prospects.length} au total</span></div>
      <div class="bignum">${num(srcs[0].n)} <span style="font-size:14px;color:var(--muted);font-weight:500;font-family:var(--font)">via ${SRC[srcs[0].k].t.toLowerCase()}</span></div>
      <div class="lines" style="margin-top:14px">${srcs.map(s=>`<div class="line"><span class="l">${SRC[s.k].t}</span><span class="r num">${s.n} · ${s.w} signé${s.w>1?'s':''}</span><span class="meter"><i class="${s.k===srcs[0].k?'hot':''}" style="width:${s.n/smax*100}%"></i></span></div>`).join('')}</div>
      ${RS.length?`<div class="bh" style="margin-top:18px"><h2>Qui répond aux messages</h2><span class="right sub">par source de récolte</span></div><div class="lines">${RS.map(s=>`<div class="line"><span class="l" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.k)}</span><span class="r num">${s.r} / ${s.n} · ${pc(s.r,s.n)}</span><span class="meter"><i style="width:${s.r/s.n*100}%"></i></span></div>`).join('')}</div>`:''}
      <div class="bh" style="margin-top:18px"><h2>Vidéos qui ramènent le plus</h2><span class="right"><a class="btn sm" href="#videos">Vidéos</a></span></div>
      <div class="lines">${pub.length?pub.map(v=>`<div class="line"><span class="l" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(v.titre)}</span><span class="r num">${v.ins} inscrit${v.ins>1?'s':''}${v.clics?' · '+Math.round(v.ins/v.clics*100)+' %':''}</span></div>`).join(''):'<p class="empty">Aucune vidéo publiée avec un lien.</p>'}</div>
    </section>
  </div>
  ${semBlock()}
  <div class="split first">
    <section class="block"><div class="bh"><h2>Aujourd'hui</h2><span class="sub">${T0.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})}</span><span class="right"><a class="btn sm" href="#prospection">Prospecter</a><a class="btn sm" href="#agenda">Agenda</a><button class="btn sm" data-newvideo>+ Idée</button></span></div>
      ${todayBlock()}
      <div class="agenda" style="margin-top:14px">${dayEv(TODAY).slice(0,6).map(e=>`<div class="ev${e.g&&!e.cal?' gg':''}" style="--c:${catOf(e).c}"><span class="h">${e.h||'Journée'}</span><span class="bar"></span><span style="min-width:0"><span class="t">${esc(titre(e))}</span><br><span class="s">${esc(e.s)}</span></span>${e.k==='meet'&&e.pid?`<button class="btn sm" data-open="${e.pid}">Fiche</button>`:''}</div>`).join('')||'<p class="empty">Rien dans l\'agenda aujourd\'hui.</p>'}</div>
    </section>
    <section class="block"><div class="bh"><h2>À relancer</h2><span class="right"><a class="btn sm" href="#crm">Tout le CRM</a></span></div>
      <div class="lines">${todo.length?todo.slice(0,REL_N).map(relLine).join('')+(todo.length>REL_N?`<details class="plus" data-rel ${REL_OPEN?'open':''}><summary><span class="o">Voir les ${todo.length-REL_N} autres</span><span class="c">Réduire</span></summary>${todo.slice(REL_N).map(relLine).join('')}</details>`:''):'<p class="empty">Rien en retard.</p>'}</div>
      <div class="bh" style="margin-top:18px"><h2>Renouvellements</h2><span class="right"><a class="btn sm" href="#athletes">Athlètes</a></span></div>
      <div class="lines">${renouv.length?renouv.map(a=>`<div class="line"><span class="l">${esc(a.prenom)}<small>${esc(a.offre||'')} · fin le ${fmtS(a.fin)}</small></span><span class="r quick">${RENOUV()[a.id]?'<span class="tag neutral">lien envoyé</span>':''}<span class="tag ${diff(a.fin)<=7?'bad':'warn'}">J-${diff(a.fin)}</span></span></div>`).join(''):'<p class="empty">Rien dans les 14 jours.</p>'}</div>${(()=>{const h=mensuelsBlock(true);return h?`<div class="bh" style="margin-top:18px"><h2>Mensualités à encaisser</h2><span class="right"><a class="btn sm" href="#ventes">Ventes</a></span></div>`+h:''})()}
    </section>
  </div>
  <section class="block"><div class="bh"><h2 class="t">Prospects chauds</h2><span class="badge plain">${open_().length}</span><span class="right"><a class="btn sm" href="#crm">Voir le CRM</a><button class="btn sm primary" data-add>+ Nouveau prospect</button></span></div>
    ${lignes.length?tableHTML(lignes):'<p class="empty">Aucun prospect en cours. Ajoute-en un, ou attends les inscrits de tes vidéos.</p>'}
  </section>`;
}
// liste Follow-up : qui, sa situation, quand le recontacter
function suiviHTML(list){
  const quand=p=>p.next_date?`<b>${fmtL(p.next_date)}</b> <span style="color:var(--muted)">· ${rel(p.next_date)}</span>${diff(p.next_date)<=0?' <span class="tag warn">à faire</span>':''}`:'<span style="color:var(--dim)">—</span>';
  return `<div class="tw"><table class="tsuivi"><thead><tr><th>Prospect</th><th>Sa situation</th><th>Le recontacter</th><th>Pour</th></tr></thead><tbody>
  ${list.map(p=>`<tr class="row" data-open="${p.id}"><td><span class="who"><span class="av ${avc(p)}">${ini(p.prenom)}</span><span class="name">${esc(p.prenom)}</span></span></td><td class="sitc">${esc(situation(p))||'<span style="color:var(--dim)">—</span>'}</td><td class="date" style="white-space:nowrap">${quand(p)}</td><td style="color:var(--muted)">${esc(p.action||'')}</td></tr>`).join('')}</tbody></table></div>
  <div class="mlist">${list.map(p=>`<button class="mrow" data-open="${p.id}"><span class="t">${esc(p.prenom)}</span><span class="e num">${p.next_date?fmtS(p.next_date):''}</span><span class="s"><b style="color:${p.next_date&&diff(p.next_date)<=0?'var(--red)':'var(--fg)'};font-weight:500">${p.next_date?rel(p.next_date):''}</b> · ${esc(p.action||'')}</span>${situation(p)?`<span class="s f">${esc(situation(p))}</span>`:''}</button>`).join('')}</div>`;
}
function tableHTML(list){
  return `<div class="tw"><table><thead><tr><th>Prospect</th><th>Source et étape</th><th>Objectif</th><th class="r">Offre</th><th>Chances de signer</th><th>Dernier contact</th><th>Prochaine action</th></tr></thead><tbody>
  ${list.map(p=>`<tr class="row" data-open="${p.id}"><td><span class="who"><span class="av ${avc(p)}">${ini(p.prenom)}</span><span class="name">${esc(p.prenom)}</span></span></td><td><span class="pills">${srcPill(p)}${stPill(p.etape)}${tempTag(p)}</span></td><td style="color:var(--muted);max-width:240px;overflow:hidden;text-overflow:ellipsis">${esc(p.objectif||'')}</td><td class="r num">${offreCell(p)}</td><td>${chanceHTML(chance(p))}</td><td style="color:var(--muted);max-width:220px">${lastFait(p)?`<span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(lastFait(p))}</span>`:lastC(p)}</td><td class="date">${p.next_date&&!['gagne','perdu'].includes(p.etape)?`<b>${fmtS(p.next_date)}</b> · ${esc(p.action||'')}${diff(p.next_date)<0?' <span class="tag bad">retard</span>':diff(p.next_date)===0?' <span class="tag warn">aujourd\'hui</span>':''}`:p.etape==='gagne'?'<span class="tag up">Signé</span>':`<span style="color:var(--dim)">${esc(p.etape==='perdu'&&p.action||'—')}</span>`}</td></tr>`).join('')}</tbody></table></div>
  <div class="mlist">${list.map(p=>`<button class="mrow" data-open="${p.id}"><span class="t">${esc(p.prenom)}</span><span class="e num">${offreCell(p)}</span><span class="s">${p.next_date&&!['gagne','perdu'].includes(p.etape)?`<b style="color:${diff(p.next_date)<=0?'var(--red)':'var(--fg)'};font-weight:500">${diff(p.next_date)<0?'En retard · ':''}${rel(p.next_date)}</b> · `+esc(p.action||''):etapeT(p.etape)}</span><span class="p">${stPill(p.etape)}</span>${lastFait(p)?`<span class="s f">Fait ${esc(lastFait(p))}</span>`:''}${tempTag(p)?`<span class="s tg">${tempTag(p)}</span>`:''}</button>`).join('')}</div>`;
}
// Recherche par nom (ou @Instagram) : sans accents ni majuscules, la liste se met à jour à chaque lettre
let rech='';
const sansAcc=t=>(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function crmList(){
  let list=filtre==='all'?[...S.prospects].sort((a,b)=>{const A=FERME.includes(a.etape),B=FERME.includes(b.etape);if(A!==B)return A?1:-1;return (a.next_date||'9').localeCompare(b.next_date||'9')}):S.prospects.filter(p=>p.etape===filtre);
  const q=sansAcc(rech).replace(/^@/,'');
  if(q)list=list.filter(p=>sansAcc(p.prenom).includes(q)||sansAcc(p.insta).includes(q));
  return list;
}
function crmListHTML(list){return list.length?(filtre==='suivi'?suiviHTML(list):tableHTML(list)):filtre==='suivi'&&!rech.trim()?'<p class="empty">Personne à recontacter. Quand un prospect n\'est pas prêt, ouvre sa fiche et choisis « À recontacter… ».</p>':rech.trim()?`<p class="empty">Personne ne correspond à « ${esc(rech.trim())} ».</p>`:'<p class="empty">Personne ici pour l\'instant.</p>'}
const ICON_LOUPE='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
function vCRM(){
  const list=crmList();
  return `<section class="block"><div class="bh"><h2 class="t">Prospects</h2><span class="badge plain" id="crm-n">${list.length}</span><span class="right"><label class="srch${rech?' on':''}">${ICON_LOUPE}<input id="crm-q" type="search" placeholder="Rechercher un nom" aria-label="Rechercher un prospect par nom" autocomplete="off" spellcheck="false" value="${esc(rech)}"><button type="button" class="x" data-rechx aria-label="Effacer la recherche"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button></label><button class="btn sm primary" data-add>+ Nouveau prospect</button></span></div>
  <div class="cvue" role="tablist" aria-label="Affichage"><button role="tab" aria-selected="${crmVue!=='liste'}" class="${crmVue!=='liste'?'on':''}" data-cvue="closing">Tableau de closing</button><button role="tab" aria-selected="${crmVue==='liste'}" class="${crmVue==='liste'?'on':''}" data-cvue="liste">Liste</button></div>
  ${crmVue!=='liste'?'</section>'+vClosingAvecPertes():''}${crmVue==='liste'?`<div class="pills" style="gap:6px;margin-bottom:14px"><button class="btn sm ${filtre==='all'?'on':''}" data-filtre="all">Tous</button>${ETAPES.map(e=>`<button class="btn sm ${filtre===e.k?'on':''}" data-filtre="${e.k}">${e.t} <span class="num" style="opacity:.6">${S.prospects.filter(p=>p.etape===e.k).length}</span></button>`).join('')}</div>
  ${filtre==='perdu'?raisonsHTML():filtre==='suivi'?'<p class="sub" style="color:var(--muted);margin:-4px 0 16px;max-width:620px">Les prospects pas prêts pour l\'instant. Le jour venu, ils remontent tout seuls dans « À relancer ».</p>':''}
  <div id="crm-list">${crmListHTML(list)}</div></section>`:''}`;
}
function majRech(){
  const L=crmList();$('crm-list').innerHTML=crmListHTML(L);$('crm-n').textContent=L.length;
  const lab=$('crm-q').closest('.srch');lab.classList.toggle('on',!!rech);
}
document.addEventListener('input',e=>{if(e.target.id!=='crm-q')return;
  // depuis le tableau de closing : la recherche bascule sur la liste
  if(crmVue!=='liste'){crmVue='liste';filtre='all';rech=e.target.value;render();const i=$('crm-q');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}return}
  // on cherche dans tout le monde : si une étape était choisie, on repasse sur « Tous »
  if(!rech&&filtre!=='all'){filtre='all';document.querySelectorAll('[data-filtre]').forEach(b=>b.classList.toggle('on',b.dataset.filtre==='all'))}
  rech=e.target.value;majRech()});
document.addEventListener('keydown',e=>{
  if(e.target.id==='crm-q'&&e.key==='Escape'){rech='';e.target.value='';majRech();e.target.blur();return}
  // « / » ou Cmd+K ouvre la recherche sur la page Prospects
  if(route==='crm'&&$('crm-q')&&((e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))||(e.key==='k'&&(e.metaKey||e.ctrlKey)))){e.preventDefault();$('crm-q').focus();$('crm-q').select()}
});
document.addEventListener('click',e=>{if(e.target.closest('[data-rechx]')){e.preventDefault();rech='';const i=$('crm-q');i.value='';majRech();i.focus()}});
// Pourquoi je perds (qg-v49) : les raisons écrites à la main, rangées en grandes familles (la plus fréquente en premier), avec des exemples
const PERTES=[
  ['Pas le moment',/moment|plus tard|reviendra|pas maintenant|testera|rappeler/],
  ['Argent',/prix|fonds|\bcher\b|argent|budget|moyens|financ|payer|etudiant/],
  ['Pas intéressé par un coaching',/pas interess|nope|non du tout|ne cherche pas|pas envie|pas besoin|tout seul/],
  ['Déjà coaché ou dans une team',/coach|suivi par|team|deja avec|club/],
  ['Pas la cible (pas de street lifting)',/jamais essaye|pas de sl|muscu|pas \+ que|transformation|pas encore de traction|pas de compete|calisth/],
  ['Ne répond plus',/repond|repons|ghost|vu sans|silence/],
  ['Pas sérieux',/serieux/]];
const familleDe=r=>{const t=sansAcc(r);if(!t)return 'Pas précisée';for(const [k,re] of PERTES)if(re.test(t))return k;return 'Autre'};
// raison choisie ; si c'est « Autre » (ou rien), on va chercher la vraie raison dans ses notes (« vocal vu, sans réponse »…)
const NOTE_AUTO=/^(ajoute au crm|fait :|«|offre perso|follow-up :)/;
const raisonDe=p=>{
  let a=(p.action||'').trim();
  if(!a)for(const n of notesOf(p)){const m=String(n.t||'').match(/raison : (.+)$/);if(m){a=m[1].trim();break}}
  if(a&&familleDe(a)!=='Autre')return a;
  for(const n of notesOf(p)){const t=String(n.t||'');if(NOTE_AUTO.test(sansAcc(t))||/raison : /.test(t))continue;
    for(const ph of t.split(/(?<=[.;!?])\s+|\s+→\s+/)){const s=ph.replace(/^(bilan|synchro) dm[^:]*:\s*/i,'').replace(/[.;]\s*$/,'').trim();const f=familleDe(s);if(f!=='Autre'&&f!=='Pas précisée')return s}}
  return a};
function pertesHTML(seule){
  const L=S.prospects.filter(p=>p.etape==='perdu');if(!L.length)return '';
  const c={};L.forEach(p=>{const r=raisonDe(p),k=familleDe(r);(c[k]=c[k]||[]).push(r)});
  const R=Object.entries(c).sort((a,b)=>b[1].length-a[1].length),mx=R[0][1].length,nS=suivis().length;
  const corps=`<div class="lines pertes">${R.map(([k,ex],i)=>{const ux=[...new Set(ex.filter(e=>e&&sansAcc(e)!==sansAcc(k)))].slice(0,3);return `<div class="line"><span class="l">${esc(k)}${ux.length?`<small>${ux.map(e=>'« '+esc(e.length>70?e.slice(0,68)+'…':e)+' »').join(' · ')}</small>`:''}</span><span class="r num">${ex.length} · ${Math.round(ex.length/L.length*100)} %</span><span class="meter loss"><i class="${i?'':'hot'}" style="width:${ex.length/mx*100}%"></i></span></div>`}).join('')}</div>`;
  if(seule)return corps;
  return `<section class="block"><div class="bh"><h2 class="t">Pourquoi je perds</h2><span class="sub">${L.length} perdu${L.length>1?'s':''} depuis le début${nS?` · + ${nS} à recontacter plus tard`:''}</span></div>${corps}</section>`;
}
const raisonsHTML=()=>{const h=pertesHTML(true);return h?`<div style="margin:0 0 18px;max-width:760px">${h}</div>`:''};
// Profil Instagram relevé par Claude à la récolte (reglages.ig_profils = { id compte : { n: nom, b: bio, a: abonnés, p: photo en data:image } })
const PROF=x=>(S.prof||{})[x.id]||{};
const photoOk=u=>typeof u==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u);
// « ⭐ PRIORITÉ · Commente chez @x : « texte » » → priorité, d'où il vient, ce qu'il a écrit
const provOf=x=>{let t=String(x.provenance||'').trim();const prio=/^⭐\s*PRIORIT[ÉE]\s*·\s*/i.test(t);t=t.replace(/^⭐\s*PRIORIT[ÉE]\s*·\s*/i,'');const m=t.match(/^([^«:]*?)\s*:\s*«\s*([\s\S]*?)\s*»?\s*$/);return {prio,src:m?m[1].trim():t,quote:m?m[2].trim():''}};
const abo=n=>n==null||n===''?'':(+n>=1e4?(Math.round(+n/100)/10).toLocaleString('fr-FR')+' k':(+n).toLocaleString('fr-FR'))+' abonné'+(+n>1?'s':'');
function igFiche(x){
  const f=PROF(x),v=provOf(x),env=!x.fait&&IGENV()[x.id],reel=IGREEL()[x.id];
  const ph=photoOk(f.p)?`<img class="igph" src="${f.p}" alt="" loading="lazy" decoding="async">`:`<span class="igph none" aria-hidden="true">${esc(ini(f.n||x.handle))}</span>`;
  const meta=[f.n?esc(f.n):'',abo(f.a)].filter(Boolean).join(' · ');
  return `<article class="igf${x.fait?' done':''}${env?' env':''}">
    <a class="igpl" href="${igUrl(x.handle)}" target="_blank" rel="noopener" aria-label="Ouvrir @${esc(x.handle)} sur Instagram">${ph}</a>
    <div class="igb">
      <div class="igh"><a class="h" href="${igUrl(x.handle)}" target="_blank" rel="noopener">@${esc(x.handle)}</a>${v.prio?'<span class="tag bad">priorité</span>':x.chaud?'<span class="tag bad">chaud</span>':'<span class="tag neutral">tiède</span>'}${x.fait?'<span class="tag up">contacté</span>':''}</div>
      ${meta?`<div class="igm">${meta}</div>`:''}
      ${f.b?`<p class="igbio">${esc(f.b)}</p>`:`<p class="igbio vide">${f.n||f.a!=null?'Pas de bio.':'Profil pas encore relevé.'}</p>`}
      <p class="igsrc">${esc(v.src||'')}${reel?' · « '+esc(videoT(reel))+' »':''}</p>
      ${v.quote?`<blockquote class="igq">« ${esc(v.quote)} »</blockquote>`:''}
      ${env&&envDe(x).v&&msgPour(x,envDe(x).v)?`<p class="igmsg"><span class="tag violet">Message ${esc(lettreMsg(envDe(x).v))}</span> ${esc(msgPour(x,envDe(x).v))}</p>`:''}
      <div class="igact">${!x.fait?`<button class="btn sm ${env?'primary':''}" data-igenv="${x.id}" title="Claude lui envoie le message sur Instagram, puis coche la case s'il est bien parti">${env?'✓ À envoyer':'Envoyer'}</button>`:''}<a class="btn sm" href="${igUrl(x.handle)}" target="_blank" rel="noopener" aria-label="Voir le profil sur Instagram" title="Voir le profil sur Instagram">${ICON.ig}</a><button class="btn sm" data-igprospect="${x.id}" title="En faire un prospect">→ CRM</button><button class="btn sm" data-igdel="${x.id}" aria-label="Retirer de la liste" title="Retirer de la liste">✕</button><button class="btn sm igok ${x.fait?'on':''}" data-ig="${x.id}" title="${x.fait?'Annuler':'Je lui ai écrit moi-même'}">${x.fait?'✓ Contacté':'Fait'}</button></div>
    </div></article>`;
}
function vProsp(){
  const rest=S.ig.filter(x=>!x.fait).length;
  const w7=k=>diff(k)>-7;
  const dm7=Object.entries(S.dm).filter(([k])=>w7(k)).reduce((s,[,v])=>s+v,0);
  const rep7=S.ig.filter(x=>x.repondu&&x.fait_le&&w7(x.fait_le)).length;
  const num7=S.prospects.filter(p=>p.source==='ig'&&w7(p.created_at.slice(0,10))).length;
  const app7=S.agenda.filter(e=>e.k==='meet'&&w7(e.d)&&diff(e.d)<=0).length;
  const stats=[{t:'DM envoyés',n:dm7},{t:'Réponses',n:rep7},{t:'Numéros',n:num7},{t:'Appels',n:app7}];
  // à contacter (priorités d'abord, dans l'ordre de la récolte), puis ceux cochés aujourd'hui, grisés
  const todoList=S.ig.filter(x=>!x.fait).concat(S.ig.filter(x=>x.fait&&x.fait_le===TODAY));
  const nE=nEnv();
  return `
  <div class="kpis">${stats.map((s,i)=>`<div class="kpi"><span class="lab">${s.t}${i?`<span class="tag neutral">${stats[i-1].n?Math.round(s.n/stats[i-1].n*100)+' %':'—'}</span>`:'<span class="tag up">7 jours</span>'}</span><span class="val">${num(s.n)}</span></div>`).join('')}</div>
  ${msgBlock()}
  <section class="block"><div class="bh"><h2 class="t">À contacter</h2><span class="badge plain">${rest} restant${rest>1?'s':''}</span>${nE?`<span class="badge plain">${nE} à envoyer par Claude</span>`:''}<span class="right"><button class="btn sm" data-addig>+ Ajouter un @</button></span></div>
    <p class="sub igaide">Touche <b>Envoyer</b> sur ceux que tu valides : Claude leur écrit et coche la case quand le message est parti. Photo ou pseudo : ouvre le profil Instagram.</p>
    ${todayBlock()}
    <div class="igg">${todoList.length?todoList.map(igFiche).join(''):'<p class="empty">Liste vide. Demande à Claude une nouvelle récolte, ou ajoute un @ toi-même.</p>'}</div>
  </section>
  ${asBlock()}`;
}
// Réels à refaire (qg-v53) : de vrais réels qui ont marché, récoltés par Claude, à refaire à sa sauce pour le street lifting.
// Table « reels » (une ligne par réel). La vidéo est copiée dans le stockage Supabase « reels » par la fonction copier-reels
// (toutes les 10 min) : r.vf = chemin de la copie → lisible tous les jours. Le fil se charge par paquets de 24 en défilant.
const RL_CHAMPS='id,url,compte,abo,vues,likes,coms,publie,img,mini,vid,vf,titre,sujet,pourquoi,adaptation,cta,lieu,niche,motcle,statut,le,video,ajoute';
const RL_PAQUET=24;
const RL_FILTRES=[{k:'tous',t:'Tous'},{k:'maison',t:'Faisable chez toi'},{k:'salle',t:'À la salle'},{k:'motcle',t:'Mot-clé en com'},{k:'ailleurs',t:'Autres domaines'}];
const RL_TRIS=[{k:'coms',t:'Plus commentés'},{k:'vues',t:'Plus vus'},{k:'ajoute',t:'Nouveaux'}];
const RL_SPORT=['street lifting','calisthénie','muscu','fitness'];
const RL_LIEU={maison:'Chez toi',face:'Face caméra',salle:'Salle',dehors:'Dehors'};
const RL={filtre:RL_FILTRES.some(x=>x.k===localStorage.qgRlF)?localStorage.qgRlF:'tous',tri:RL_TRIS.some(x=>x.k===localStorage.qgRlT)?localStorage.qgRlT:'coms',vue:localStorage.qgRlV==='gardes'?'gardes':'trier',items:[],fin:false,charge:false,err:false,gen:0};
const REELS=()=>[...RL.items,...(S.rlGardes||[])];   // réels chargés (fil + gardés) : pour retrouver un réel par son code
const RLN=()=>S.rlN||{todo:0,jete7:0};
// Au démarrage : les gardés (pour Vidéos) et les compteurs ; le fil se charge quand on ouvre l'onglet
async function lireReelsBase(){
  const il7=new Date(Date.now()-6*864e5).toISOString().slice(0,10);
  const n=p=>p.then(r=>r.error?0:r.count||0,()=>0);
  const [g,todo,jete7]=await Promise.all([
    T('reels').select(RL_CHAMPS).eq('statut','garde').order('le',{ascending:false}).limit(300).then(r=>r.error?[]:r.data||[],()=>[]),
    n(T('reels').select('id',{count:'exact',head:true}).eq('statut','')),
    n(T('reels').select('id',{count:'exact',head:true}).eq('statut','jete').gte('le',il7)),
  ]);
  S.rlGardes=g;S.rlN={todo,jete7};
}
function rlRequete(){
  let r=T('reels').select(RL_CHAMPS).eq('statut','');
  if(RL.filtre==='maison')r=r.in('lieu',['maison','face']);
  if(RL.filtre==='salle')r=r.in('lieu',['salle','dehors']);
  if(RL.filtre==='motcle')r=r.not('motcle','is',null).neq('motcle','');
  if(RL.filtre==='ailleurs')r=r.not('niche','in','('+RL_SPORT.map(x=>'"'+x+'"').join(',')+')');
  return r.order(RL.tri,{ascending:false,nullsFirst:false}).order('id');
}
async function rlCharger(){
  if(RL.charge||RL.fin)return;RL.charge=true;RL.err=false;const gen=RL.gen;
  const k=RL.items.filter(x=>!x.statut).length;   // les réels gardés restent affichés mais ne comptent plus dans « à trier »
  const r=await rlRequete().range(k,k+RL_PAQUET-1).then(x=>x,()=>({error:1}));
  if(gen!==RL.gen)return;   // filtre ou tri changé entre-temps
  RL.charge=false;
  if(r.error){RL.err=true;rlMajFin();return}
  const deja=new Set(RL.items.map(x=>x.id)),neufs=(r.data||[]).filter(x=>!deja.has(x.id));
  RL.items.push(...neufs);if((r.data||[]).length<RL_PAQUET)RL.fin=true;
  if(route!=='reels')return;
  const g=$('rlg');if(g)g.insertAdjacentHTML('beforeend',neufs.map(reelFiche).join(''));
  rlMajFin();setTimeout(figerMinis,400);
  // l'écran est grand et la fin est encore visible : on enchaîne
  const f=$('rlfin');if(!RL.fin&&f&&f.getBoundingClientRect().top<innerHeight+900)setTimeout(rlCharger,50);
}
function rlMajFin(){
  const f=$('rlfin');if(!f)return;
  f.innerHTML=RL.err?`<p class="empty">Le chargement n'a pas marché. <button class="btn sm" data-rlplus>Réessayer</button></p>`
    :RL.fin?(RL.items.length?`<p class="empty">C'est tout pour ce filtre : ${num(RL.items.length)} réel${RL.items.length>1?'s':''}. Demande à Claude une nouvelle récolte.</p>`
      :`<p class="empty">${RL.filtre==='tous'?'Plus rien à trier. Demande à Claude une nouvelle récolte de réels qui ont marché.':'Rien à trier dans ce filtre pour l\'instant.'}</p>`)
    :`<div class="rlsk" aria-label="Chargement des réels"><div></div><div></div></div>`;
}
let RL_OBS=null;
function rlGuetter(){
  const f=$('rlfin');if(!f)return;if(RL_OBS)RL_OBS.disconnect();
  RL_OBS=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting))rlCharger()},{rootMargin:'900px 0px'});RL_OBS.observe(f);
}
function rlChoisir(f,t){
  if(f)RL.filtre=localStorage.qgRlF=f;if(t)RL.tri=localStorage.qgRlT=t;
  RL.items=[];RL.fin=false;RL.charge=false;RL.err=false;RL.gen++;render();
}
const nbK=n=>{if(n==null||n==='')return '';n=+n;return n>=1e6?(Math.round(n/1e5)/10).toLocaleString('fr-FR')+' M':n>=1e4?Math.round(n/1e3).toLocaleString('fr-FR')+' k':n>=1e3?(Math.round(n/100)/10).toLocaleString('fr-FR')+' k':n.toLocaleString('fr-FR')};
const RLSTAT=[['vues','vues'],['likes','j\'aime'],['coms','commentaires']];
// Miniature : image figée (data:image) ou, juste après la récolte, l'adresse Instagram (valable quelques jours) que le QG fige tout seul
const miniSrc=r=>photoOk(r.mini)?r.mini:(/^https:\/\/[\w.-]+\.(cdninstagram\.com|fbcdn\.net)\//.test(r.img||'')?r.img:'');
let MINI_BUSY=false;
async function figerMinis(){
  if(MINI_BUSY)return;const vus=new Set(),a=REELS().filter(r=>!vus.has(r.id)&&vus.add(r.id)&&!photoOk(r.mini)&&r.img).slice(0,10);if(!a.length)return;MINI_BUSY=true;
  for(const r of a){try{const b=await fetch(r.img,{mode:'cors'}).then(x=>{if(!x.ok)throw new Error(x.status);return x.blob()});const bm=await createImageBitmap(b);const w=144,h=Math.round(bm.height*w/bm.width);const c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(bm,0,0,w,h);const mini=c.toDataURL('image/jpeg',.72);if(!(await T('reels').update({mini,img:null}).eq('id',r.id)).error){r.mini=mini;r.img=null}}catch(_){r.img=null}}
  MINI_BUSY=false;
}
function rlTags(r){
  const t=[];
  if(RL_LIEU[r.lieu])t.push(`<span class="tag ${r.lieu==='maison'||r.lieu==='face'?'up':'neutral'}">${RL_LIEU[r.lieu]}</span>`);
  if(r.motcle)t.push(`<span class="tag bad">Mot-clé « ${esc(r.motcle)} »</span>`);else if(r.cta)t.push(`<span class="tag bad">${esc(r.cta)}</span>`);
  if(r.niche&&!RL_SPORT.includes(r.niche))t.push(`<span class="tag violet">${esc(r.niche)}</span>`);
  return t.join('');
}
// Réel gardé : la fiche reste telle quelle (vidéo comprise), avec une coche et son étape dans Vidéos
const rlEtape=r=>{const v=S.videos.find(x=>x.slug===r.video);return v?(v.statut===1?'à tourner':STEPS[v.statut-1].toLowerCase()):'retiré de Vidéos'};
const rlGardeEtat=r=>`<a class="rlgd" href="#videos" title="Voir dans Vidéos"><span class="tag up">✓ Gardé</span><span>${rlEtape(r)}</span></a>`;
function reelFiche(r){
  const src=miniSrc(r),ok=r.statut==='garde';
  const mini=src?`<img class="rlmini" src="${src}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">`:`<span class="rlmini none" aria-hidden="true">${ICON.reel}</span>`;
  const st=RLSTAT.filter(([k])=>r[k]!=null&&r[k]!=='').map(([k,t])=>`<span><b class="num">${nbK(r[k])}</b> ${t}</span>`).join('');
  return `<article class="rlf${ok?' rlok':''}" data-rlid="${esc(r.id)}">
    <button class="rlpl" data-rlplay="${esc(r.id)}" aria-label="Lire le réel de @${esc(r.compte)}">${mini}${ok?'<span class="rlokb" aria-hidden="true">✓</span>':''}<span class="rlplay" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg></span></button>
    <div class="rlb">
      <div class="igh"><a class="h" href="${igUrl(r.compte)}" target="_blank" rel="noopener">@${esc(r.compte)}</a>${r.abo?`<span class="igm">${abo(r.abo)}</span>`:''}</div>
      ${st?`<div class="rlst">${st}</div>`:''}
      ${rlTags(r)?`<div class="pills rltags">${rlTags(r)}</div>`:''}
      ${r.sujet?`<p class="rlsuj">${esc(r.sujet)}</p>`:''}
      ${r.pourquoi?`<p class="rlwhy"><b>Pourquoi ça a marché</b> ${esc(r.pourquoi)}</p>`:''}
      ${r.adaptation?`<div class="rlad"><span class="k">Ton adaptation</span>${esc(r.adaptation)}</div>`:''}
      <div class="igact"><button class="btn sm" data-rlplay="${esc(r.id)}">▶ Lire</button><a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener" aria-label="Ouvrir sur Instagram" title="Ouvrir sur Instagram">${ICON.ig}</a>${ok?rlGardeEtat(r):`<button class="btn sm rljet" data-rljet="${esc(r.id)}">Jeter</button><button class="btn sm primary" data-rlgarde="${esc(r.id)}" title="Ajouter à « À tourner » dans Vidéos">Garder</button>`}</div>
    </div></article>`;
}
function vReels(){
  const gard=S.rlGardes||[],n=RLN(),w7=r=>r.le&&diff(r.le)>-7,G=RL.vue==='gardes';
  const stats=[{t:'À trier',n:n.todo},{t:'Gardés',n:gard.filter(w7).length,s:'7 jours'},{t:'Jetés',n:n.jete7,s:'7 jours'},{t:'Tournés',n:gard.filter(r=>{const v=S.videos.find(x=>x.slug===r.video);return v&&v.statut>=2}).length}];
  const cp=S.reg.reels_copie;
  setTimeout(()=>{if(G){if(RL_OBS)RL_OBS.disconnect();setTimeout(figerMinis,400);return}rlMajFin();rlGuetter();if(!RL.items.length&&!RL.fin)rlCharger();else setTimeout(figerMinis,400)},0);
  // deux onglets : « À trier » (le fil) et « Gardés » (les mêmes fiches, vidéo comprise)
  const onglets=`<div class="rltabs" role="tablist" aria-label="Réels">${[['trier','À trier',n.todo],['gardes','Gardés',gard.length]].map(([k,t,c])=>`<button class="rltab${RL.vue===k?' on':''}" role="tab" aria-selected="${RL.vue===k}" data-rlvue="${k}">${t}<span class="badge plain">${num(c)}</span></button>`).join('')}</div>`;
  return `
  <div class="kpis">${stats.map(s=>`<div class="kpi"><span class="lab">${s.t}${s.s?`<span class="tag neutral">${s.s}</span>`:''}</span><span class="val">${num(s.n)}</span></div>`).join('')}</div>
  <section class="block"><div class="bh">${onglets}<span class="right">${G?`<a class="btn sm" href="#videos">Voir Vidéos</a>`:`<span class="seg2" role="group" aria-label="Trier">${RL_TRIS.map(x=>`<button class="${RL.tri===x.k?'on':''}" data-rltri="${x.k}" aria-pressed="${RL.tri===x.k}">${x.t}</button>`).join('')}</span>`}</span></div>
  ${G?`<p class="sub igaide">Les réels que tu as gardés, avec leur vidéo : clique sur l'image pour la regarder. Ils sont aussi dans Vidéos, à tourner.</p>
    ${gard.length?`<div class="rlg" id="rlgg">${gard.map(reelFiche).join('')}</div>`:`<p class="empty">Pas encore de réel gardé. Dans « À trier », <b>Garder</b> met de côté ceux qui te parlent.</p>`}`
  :`<p class="sub igaide">De vrais réels qui ont cartonné (mot-clé en commentaire, abonnés, beaucoup de j'aime), dans ta niche ou ailleurs : tu les refais à ta façon pour le street lifting. <b>Garder</b> le met de côté (il reste affiché ici et part dans tes vidéos à tourner), <b>Jeter</b> le retire.${cp&&cp.copies?` Les vidéos sont copiées dans le QG pour rester lisibles : ${num(cp.copies)} pour l'instant.`:''}</p>
    <div class="pills rlfil" role="group" aria-label="Filtrer">${RL_FILTRES.map(x=>`<button class="btn sm ${RL.filtre===x.k?'on':''}" data-rlfil="${x.k}" aria-pressed="${RL.filtre===x.k}">${x.t}</button>`).join('')}</div>
    <div class="rlg" id="rlg">${RL.items.map(reelFiche).join('')}</div>
    <div class="rlfin" id="rlfin"></div>`}
  </section>`;
}
// Lecteur : la copie gardée dans le QG (lien signé valable 6 h), sinon l'adresse Instagram tant qu'elle marche (oe = date de fin, en hexadécimal)
const vidOk=r=>{const u=String(r.vid||'');if(!/^https:\/\/[\w.-]+\.(cdninstagram\.com|fbcdn\.net)\//.test(u))return false;const m=u.match(/[?&]oe=([0-9A-Fa-f]+)/);return !m||parseInt(m[1],16)*1000>Date.now()+60e3};
const RL_URLS={};
async function rlLien(r){
  if(r.vf){
    const c=RL_URLS[r.vf];if(c&&c.t>Date.now())return c.u;
    const x=await SB.storage.from('reels').createSignedUrl(r.vf,6*3600).catch(()=>null);
    const u=x&&x.data&&x.data.signedUrl;if(u){RL_URLS[r.vf]={u,t:Date.now()+5.5*3600e3};return u}
  }
  return vidOk(r)?r.vid:null;
}
const vidSecours=r=>`<div class="rlexp">${miniSrc(r)?`<img src="${miniSrc(r)}" alt="">`:''}<p><b>Vidéo pas encore dans le QG.</b> ${r.vid?'Elle est en train d\'être copiée (10 minutes au plus) : réessaie tout à l\'heure, ou ouvre-la':'Instagram a changé son adresse avant la copie : demande à Claude de la rafraîchir, ou ouvre-la'} sur Instagram (bouton en bas).</p></div>`;
let RL_COURANT=null;
async function lireReel(id){
  const r=REELS().find(x=>x.id===id);if(!r)return;RL_COURANT=id;
  const G=RL.vue==='gardes'&&r.statut==='garde',liste=G?(S.rlGardes||[]):RL.items,i=liste.findIndex(x=>x.id===id),prev=i>0?liste[i-1]:null,next=i>=0?liste[i+1]||null:null;
  const st=RLSTAT.filter(([k])=>r[k]!=null&&r[k]!=='').map(([k,t])=>`<b class="num">${nbK(r[k])}</b> ${t}`).join(' · ');
  window.__rlSecours=vidSecours(r);
  sheet.querySelectorAll('video').forEach(v=>{try{v.pause()}catch(_){}});
  showSheet(`<div class="sh"><div style="min-width:0"><h3>@${esc(r.compte)}</h3><span class="sub">${st}</span></div>${X}</div>
  <div class="sb rlsb"><div class="rlvid" id="rlvid"><div class="rlload" role="status" aria-label="Chargement de la vidéo"></div></div>
    <div class="rlctl">${i>=0?`<button class="btn sm rlfl" data-rlplay="${prev?esc(prev.id):''}" ${prev?'':'disabled'} aria-label="Réel précédent" title="Réel précédent (←)">←</button>`:''}${!r.statut?`<button class="btn sm rljet" data-rljet="${esc(r.id)}">Jeter</button><button class="btn sm primary" data-rlgarde="${esc(r.id)}">Garder</button>`:r.statut==='garde'?`<span class="tag up rlokt">✓ Gardé · ${rlEtape(r)}</span>`:''}<a class="btn sm" href="${esc(r.url)}" target="_blank" rel="noopener" aria-label="Ouvrir sur Instagram" title="Ouvrir sur Instagram">${ICON.ig}</a>${i>=0?`<span class="sub num rlpos">${i+1} / ${num(G?liste.length:Math.max(RLN().todo,liste.length))}</span><button class="btn sm rlfl" data-rlplay="${next?esc(next.id):''}" ${next?'':'disabled'} aria-label="Réel suivant" title="Réel suivant (→)">→</button>`:''}</div>
    ${rlTags(r)?`<div class="pills rltags">${rlTags(r)}</div>`:''}
    ${r.sujet?`<p class="rlsuj">${esc(r.sujet)}</p>`:''}
    ${r.pourquoi?`<p class="rlwhy"><b>Pourquoi ça a marché</b> ${esc(r.pourquoi)}</p>`:''}
    ${r.adaptation?`<div class="rlad"><span class="k">Ton adaptation</span>${esc(r.adaptation)}</div>`:''}
  </div>`);
  if(!G&&i>=liste.length-4&&!RL.fin)rlCharger();   // on charge la suite en avance
  const u=await rlLien(r);if(RL_COURANT!==id)return;const box=$('rlvid');if(!box)return;
  box.innerHTML=u?`<video src="${esc(u)}" ${miniSrc(r)?`poster="${miniSrc(r)}"`:''} controls autoplay playsinline preload="auto" onerror="this.parentNode.innerHTML=window.__rlSecours"></video>`:vidSecours(r);
}
// ← → pour passer d'un réel à l'autre dans le lecteur
document.addEventListener('keydown',e=>{
  if(e.key!=='ArrowRight'&&e.key!=='ArrowLeft')return;if(!sheet.classList.contains('on')||!$('rlvid'))return;
  const a=document.activeElement;if(a&&/INPUT|TEXTAREA|SELECT|VIDEO/.test(a.tagName))return;
  const b=sheet.querySelector(`.rlctl [aria-label="${e.key==='ArrowRight'?'Réel suivant':'Réel précédent'}"]`);if(b&&!b.disabled){e.preventDefault();b.click()}
});
// Trier un réel : une seule ligne modifiée ; dans le lecteur, on passe directement au suivant
async function trierReel(id,statut){
  const r=REELS().find(x=>x.id===id);if(!r)return;const avant=r.statut||'';
  const liste=RL.items,i=liste.findIndex(x=>x.id===id),aTrier=x=>x.id!==id&&!x.statut;
  const suivant=i>=0?liste.slice(i+1).find(aTrier)||liste.slice(0,i).reverse().find(aTrier)||null:null;   // dans le lecteur : le prochain encore à trier
  const ch={statut,le:TODAY};
  if(statut==='garde'&&!r.video){
    let slug='r-'+(slugify(r.titre||r.sujet||r.compte)||'reel');slug=slug.slice(0,40);let n=2;const b=slug;while(S.videos.some(v=>v.slug===slug)||S.liens.some(l=>l.slug===slug))slug=b+'-'+n++;
    const v=await ins('videos',{slug,titre:(r.titre||r.sujet||'Réel d\'après @'+r.compte).slice(0,120),statut:1});S.videos.push(v);await setReg('types_contenus',{...TYPES(),[slug]:'reel'});ch.video=slug;
  }
  if(statut==='jete')Object.assign(ch,{mini:null,img:null});   // la copie de la vidéo est effacée par copier-reels
  const res=await T('reels').update(ch).eq('id',id);if(res.error)throw res.error;
  Object.assign(r,ch);
  const lecteur=!!sheet.querySelector('.rlvid');
  if(statut==='jete'){
    const el=!lecteur&&!reduced&&document.querySelector(`.rlf[data-rlid="${CSS.escape(id)}"]`);
    if(el){el.classList.add('rlout');await new Promise(ok=>setTimeout(ok,220))}
    const j=liste.findIndex(x=>x.id===id);if(j>=0)liste.splice(j,1);
  }
  const n=RLN();if(!avant)n.todo=Math.max(0,n.todo-1);if(statut==='jete')n.jete7=(n.jete7||0)+1;else S.rlGardes=[r,...(S.rlGardes||[]).filter(x=>x.id!==id)];S.rlN=n;
  if(navigator.vibrate)try{navigator.vibrate(10)}catch(_){}
  render();toast(statut==='garde'?'Gardé · ajouté à « À tourner »':'Jeté');
  if(lecteur){if(suivant)lireReel(suivant.id);else closeSheet()}
}
// Contenus : vidéos YouTube (lien /go/ traçable) et réels Instagram (les @ récoltés sont reliés au réel d'où ils viennent)
const TYPES=()=>S.reg.types_contenus||{};
const isReel=v=>TYPES()[v.slug]==='reel';
const IGREEL=()=>S.reg.ig_reel||{};
// « Envoyer » : il demande à Claude d'envoyer le message validé ; Claude coche la case (et le compteur de DM) seulement si le message est vraiment parti
const IGENV=()=>S.reg.ig_envoi||{};
// Quel 1er message fait répondre (qg-v49) : reglages.ig_msgs = [{id, nom, pour:'com'|'like'|'tous', test, texte}] ; ig_comptes.msg = version envoyée ;
// ig_envoi[id] = {d: date cochée, v: version choisie} (ancien format : la date seule)
const MSGS=()=>Array.isArray(S.reg.ig_msgs)?S.reg.ig_msgs:[];
const genreIG=x=>provOf(x).quote?'com':'like';
const envDe=x=>{const e=IGENV()[x.id];return e?(typeof e==='object'?e:{d:e}):null};
function choisirMsg(x){
  const g=genreIG(x),act=MSGS().filter(m=>m.test&&m.texte);let L=act.filter(m=>m.pour===g);if(!L.length)L=act.filter(m=>m.pour==='tous');if(!L.length)L=act;if(!L.length)return null;
  // à tour de rôle depuis le jour où la plus récente de ces versions a été créée (ou modifiée) : la moins donnée passe en premier
  const d0=L.reduce((m,x)=>x.cree&&x.cree>m?x.cree:m,'0000');
  const n=id=>S.ig.filter(y=>(!y.fait&&envDe(y)&&envDe(y).v===id)||(y.fait&&y.msg===id&&(y.fait_le||'')>=d0)).length;
  return L.slice().sort((a,b)=>n(a.id)-n(b.id))[0].id;
}
const lettreMsg=id=>{const i=MSGS().filter(m=>m.texte).findIndex(m=>m.id===id);return i<0?'':String.fromCharCode(65+i)};
function msgPour(x,id){const m=MSGS().find(y=>y.id===id);if(!m||!m.texte)return '';const f=PROF(x),pn=prenom(f.n||'').replace(/[^\p{L}'-]/gu,''),c=(provOf(x).src||'').match(/@([\w.]+)/);
  return m.texte.replace(/\{pr[ée]nom\}/gi,pn&&pn.length>1?pn:'').replace(/Yo\s+!/,'Yo !').replace(/\{compte\}/gi,c?c[1]:'…')}
function msgStats(){
  const L=MSGS(),ids=[...new Set([...L.map(m=>m.id),...S.ig.filter(x=>x.fait&&x.msg).map(x=>x.msg)])],iR1=RANG.r1;
  return ids.map(id=>{const E=S.ig.filter(x=>x.fait&&x.msg===id),R=E.filter(x=>x.repondu||x.prospect_id),P=E.map(x=>x.prospect_id&&S.prospects.find(p=>p.id===x.prospect_id)).filter(Boolean);
    return {id,m:L.find(m=>m.id===id)||{id,nom:id,texte:''},n:E.length,r:R.length,a:P.filter(p=>p.etape==='gagne'||atteint(p)>=iR1).length,s:P.filter(p=>p.etape==='gagne').length}}).filter(x=>x.n||x.m.test);
}
function msgBlock(){
  const T_=msgStats();if(!T_.length)return '';
  const tx=x=>x.n?x.r/x.n:0,best=T_.filter(x=>x.n>=30).sort((a,b)=>tx(b)-tx(a))[0];
  return `<section class="block"><div class="bh"><h2 class="t">Quel 1er message fait répondre</h2><span class="sub">depuis le début · une réponse = il t'a répondu (synchro des DM) ou il est passé au CRM</span><span class="right"><button class="btn sm" data-msgadd>+ Nouvelle version</button></span></div>
    <div class="tw tw-d"><table class="tmsg"><thead><tr><th>Message</th><th class="r">Envoyés</th><th class="r">Réponses</th><th class="r">Taux</th><th class="r">Appels calés</th><th class="r">Signés</th><th></th></tr></thead><tbody>${T_.map(x=>`<tr><td class="wrap"><b>${lettreMsg(x.id)?lettreMsg(x.id)+' · ':''}${esc(x.m.nom)}</b>${x.m.texte?`<small>${esc(x.m.texte)}</small>`:''}</td><td class="r num">${x.n}</td><td class="r num">${x.r}</td><td class="r num">${x.n?`<span class="tag ${best&&best.id===x.id&&T_.filter(y=>y.n>=30).length>1?'up':'neutral'}">${pc(x.r,x.n)}</span>`:'—'}</td><td class="r num">${x.a}</td><td class="r num">${x.s}</td><td class="r"><span class="quick" style="justify-content:flex-end">${x.m.texte?`<button class="btn sm ${x.m.test?'primary':''}" data-msgtest="${esc(x.id)}" title="${x.m.test?'Le QG le donne aux comptes que tu coches':'Plus donné aux nouveaux comptes'}">${x.m.test?'En test':'Arrêté'}</button><button class="btn sm" data-msgedit="${esc(x.id)}">Modifier</button>`:''}</span></td></tr>`).join('')}</tbody></table></div>
    <p class="empty" style="margin-top:10px">Pour comparer deux messages : mets-les « En test ». Le QG les donne à tour de rôle aux comptes que tu coches « Envoyer », et Claude envoie le bon. Attends au moins 30 envois par version avant de juger.</p></section>`;
}
const nEnv=()=>S.ig.filter(x=>!x.fait&&IGENV()[x.id]).length;
const reelsPub=()=>S.videos.filter(v=>isReel(v)&&v.statut===4).sort((a,b)=>(b.publiee_le||'').localeCompare(a.publiee_le||''));
const slugify=t=>String(t||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,32).replace(/-+$/,'');
// Vues YouTube (API YouTube Data, clé publique limitée au site) : gardées 6 h sur l'appareil
const YT={v:{},t:0,busy:false};
try{const c=JSON.parse(localStorage.getItem('qg_yt')||'null');if(c){YT.v=c.v||{};YT.t=c.t||0}}catch(_){}
const ytId=u=>{const m=String(u||'').match(/(?:youtu\.be\/|v=|shorts\/|embed\/|live\/)([\w-]{11})/);return m?m[1]:null};
function ytLoad(force){
  if(!C.ytKey||YT.busy||(!force&&Date.now()-YT.t<6*3600e3))return;
  const ids=S.videos.filter(v=>!isReel(v)&&ytId(v.youtube_url)).map(v=>ytId(v.youtube_url));if(!ids.length)return;
  YT.busy=true;
  fetch(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${ids.slice(0,50).join(',')}&key=${encodeURIComponent(C.ytKey)}`).then(r=>r.json()).then(j=>{
    if(!j.items)throw new Error((j.error&&j.error.message)||'YouTube');
    j.items.forEach(x=>YT.v[x.id]=+((x.statistics||{}).viewCount||0));YT.t=Date.now();
    try{localStorage.setItem('qg_yt',JSON.stringify({v:YT.v,t:YT.t}))}catch(_){}
    if(['videos','dashboard'].includes(route))render();
  }).catch(e=>console.error('YouTube',e)).finally(()=>{YT.busy=false});
}
const vues=v=>{const i=ytId(v.youtube_url);return i&&YT.v[i]!=null?YT.v[i]:null};
function vVideos(){
  ytLoad();
  const all=S.videos.map(v=>({...v,ins:S.leadsBy[v.slug]||0,clics:S.clics[v.slug]||0}));
  const yt=all.filter(v=>!isReel(v));
  const pub=yt.filter(v=>v.statut===4),LV=v=>S.liens.filter(l=>l.video_slug===v.slug),lmC=v=>S.clics[v.slug+'/lm']||0,tc=pub.reduce((s,v)=>s+v.clics+lmC(v)+LV(v).reduce((a,l)=>a+(S.clics[l.slug]||0),0),0),tl=pub.reduce((s,v)=>s+lmC(v),0),ti=pub.reduce((s,v)=>s+v.ins,0);
  const enCours=all.filter(v=>v.statut<4);
  const steps=v=>`<span class="vstep" title="${STEPS[v.statut-1]}">${STEPS.map((_,i)=>`<i class="${i<v.statut?'on':''}"></i>`).join('')}</span>`;
  const link=v=>`${C.site}/go/${v.slug}`;
  // qg-v59 : 2 liens par vidéo. « Lien vidéo » = /go/<vidéo> : la vidéo direct, sans formulaire (sa page si elle a un lien « Page », sinon YouTube grâce au lien caché « YouTube »).
  // « Lien lead magnet » = /go/<vidéo>/lm : formulaire numéro + email puis la vidéo lead magnet ; ses clics sont comptés sous « <vidéo>/lm ». Les liens « Page » et « YouTube » ne s'affichent pas comme boutons.
  const pageDe=v=>LV(v).find(l=>/^page$/i.test(String(l.nom).trim())),ytDe=v=>LV(v).find(l=>/^youtube$/i.test(String(l.nom).trim())),autres=v=>LV(v).filter(l=>l!==pageDe(v)&&l!==ytDe(v)),aCible=v=>!!(pageDe(v)||ytDe(v)||ytId(v.youtube_url));
  const cV=v=>v.clics+[pageDe(v),ytDe(v)].reduce((s,l)=>s+(l?S.clics[l.slug]||0:0),0),tot=v=>cV(v)+lmC(v),nc=n=>`${n} clic${n>1?'s':''}`,lienLM=v=>`${C.site}/go/${v.slug}/lm`;
  const BV=v=>aCible(v)?`<button class="btn sm" data-copy="${link(v)}" title="Ouvre la vidéo directement, sans formulaire : pour l'envoyer en DM">Lien vidéo · ${nc(cV(v))}</button>`:`<button class="btn sm" data-yturl="${esc(v.slug)}">Ajouter le lien YouTube</button>`;
  const BL=v=>`<button class="btn sm" data-copy="${lienLM(v)}" title="À coller sous une vidéo YouTube : formulaire numéro + email, puis ta vidéo lead magnet">Lien lead magnet · ${nc(lmC(v))}</button>`;
  const rows=[...pub].sort((a,b)=>b.ins-a.ins||tot(b)-tot(a)), mx=Math.max(1,...rows.map(tot));
  const sig=sl=>S.prospects.filter(p=>p.video_slug===sl&&p.etape==='gagne');
  const vu=v=>{const n=vues(v);return n==null?(v.youtube_url?(C.ytKey?'…':'—'):`<button class="btn sm" data-yturl="${esc(v.slug)}">Lien YouTube</button>`):n.toLocaleString('fr-FR')};
  const reels=reelsPub().map(v=>{const ats=Object.entries(IGREEL()).filter(([,sl])=>sl===v.slug).length,pr=S.prospects.filter(p=>p.video_slug===v.slug);return {...v,ats,pr:pr.length,sg:pr.filter(p=>p.etape==='gagne').length,ca:pr.filter(p=>p.etape==='gagne').reduce((s,p)=>s+p.montant,0)}}).sort((a,b)=>b.sg-a.sg||b.pr-a.pr||b.ats-a.ats);
  const tv=pub.reduce((s,v)=>s+(vues(v)||0),0);
  return `
  <div class="kpis"><div class="kpi"><span class="lab">Vues YouTube</span><span class="val">${C.ytKey?num(tv):'—'}</span>${C.ytKey?'':'<span class="sub">lecture des vues pas encore branchée</span>'}</div><div class="kpi"><span class="lab">Clics sur les liens${tv?`<span class="tag neutral">${(tc/tv*100).toLocaleString('fr-FR',{maximumFractionDigits:1})} % des vues</span>`:''}</span><span class="val">${num(tc)}</span></div><div class="kpi"><span class="lab">Inscrits au lead magnet<span class="tag up">${tl?Math.round(ti/tl*100)+' %':'—'}</span></span><span class="val">${num(ti)}</span></div><div class="kpi"><span class="lab">Signés via une vidéo</span><span class="val">${num(S.prospects.filter(p=>p.source==='prepa'&&p.etape==='gagne').length)}</span><span class="sub">${eur(S.prospects.filter(p=>p.source==='prepa'&&p.etape==='gagne').reduce((s,p)=>s+p.montant,0))} encaissés</span></div></div>
  <section class="block"><div class="bh"><h2 class="t">Vidéos YouTube publiées</h2>${C.ytKey?`<span class="right"><button class="btn sm" data-ytsync ${YT.busy?'disabled':''}>Actualiser les vues</button></span>`:''}</div>
    <div class="tw"><table><thead><tr><th>Lien</th><th>Vidéo</th><th>Publiée</th><th class="r">Vues</th><th class="r">Clics</th><th></th><th class="r">Inscrits</th><th class="r">Signés</th><th></th></tr></thead><tbody>
    ${rows.map(v=>`<tr><td class="mono">/go/${esc(v.slug)}</td><td>${esc(v.titre)}</td><td class="date num">${v.publiee_le?fmtS(v.publiee_le):'—'}</td><td class="r num">${vu(v)}</td><td class="r num">${tot(v)}</td><td style="width:130px"><span class="meter" style="display:block;width:110px"><i class="${v===rows[0]?'hot':''}" style="width:${tot(v)/mx*100}%"></i></span></td><td class="r num">${v.ins}${lmC(v)?` <span style="color:var(--dim)">· ${Math.round(v.ins/lmC(v)*100)} %</span>`:''}</td><td class="r num">${sig(v.slug).length||'—'}</td><td class="r"><span class="quick" style="justify-content:flex-end">${BV(v)}${BL(v)}<button class="btn sm" data-addlien="${esc(v.slug)}">+ Lien</button>${v.youtube_url?`<button class="btn sm" data-yturl="${esc(v.slug)}" title="Changer le lien YouTube">▶</button>`:''}<button class="btn sm" data-delvideo="${esc(v.slug)}" aria-label="Supprimer la vidéo">✕</button></span></td></tr>${autres(v).map(l=>`<tr><td class="mono" style="color:var(--muted)">↳ /go/${esc(l.slug)}</td><td style="color:var(--muted)">${esc(l.nom)}</td><td></td><td></td><td class="r num">${S.clics[l.slug]||0}</td><td colspan="3"></td><td class="r"><span class="quick" style="justify-content:flex-end"><button class="btn sm" data-copy="${C.site}/go/${esc(l.slug)}">Copier</button><button class="btn sm" data-dellien="${esc(l.slug)}" aria-label="Supprimer le lien">✕</button></span></td></tr>`).join('')}`).join('')||'<tr><td colspan="9" class="empty">Aucune vidéo publiée.</td></tr>'}</tbody></table></div>
    <div class="mlist">${rows.map(v=>`<div class="mrow mv"><span class="t mono">/go/${esc(v.slug)}</span><span class="e num">${v.ins} inscrit${v.ins>1?'s':''}</span><span class="s">${esc(v.titre)}</span><span class="p quick">${BV(v)}${BL(v)}${autres(v).map(l=>`<button class="btn sm" data-copy="${C.site}/go/${esc(l.slug)}">${esc(l.nom)} · ${S.clics[l.slug]||0}</button>`).join('')}<button class="btn sm" data-addlien="${esc(v.slug)}">+ Lien</button><button class="btn sm" data-delvideo="${esc(v.slug)}" aria-label="Supprimer la vidéo">✕</button></span></div>`).join('')||'<p class="empty">Aucune vidéo publiée.</p>'}</div>
  </section>
  <section class="block"><div class="bh"><h2 class="t">Réels publiés</h2></div>
    ${reels.length?`<div class="tw"><table><thead><tr><th>Réel</th><th>Publié</th><th class="r">@ récoltés</th><th class="r">Prospects</th><th class="r">Signés</th><th class="r">Encaissé</th></tr></thead><tbody>${reels.map(v=>`<tr><td>${esc(v.titre)}</td><td class="date num">${v.publiee_le?fmtS(v.publiee_le):'—'}</td><td class="r num">${v.ats}</td><td class="r num">${v.pr}</td><td class="r num">${v.sg||'—'}</td><td class="r num">${v.ca?eur(v.ca):'—'}</td></tr>`).join('')}</tbody></table></div>
    <div class="mlist">${reels.map(v=>`<div class="mrow"><span class="t">${esc(v.titre)}</span><span class="e num">${v.sg} signé${v.sg>1?'s':''}</span><span class="s">${v.ats} @ · ${v.pr} prospect${v.pr>1?'s':''}</span></div>`).join('')}</div>`:'<p class="empty">Aucun réel publié. Ajoute une idée de réel juste en dessous.</p>'}
  </section>
  <section class="block"><div class="bh"><h2 class="t">À tourner, à monter</h2><span class="right"><button class="btn sm primary" data-newvideo>+ Idée</button></span></div>
    <div class="lines">${enCours.map(v=>`<div class="line"><span class="l">${esc(v.titre)}<small>${isReel(v)?'Réel':'YouTube'} · ${STEPS[v.statut-1]}${(m=>m?` · <button class="lnkb" data-rlplay="${esc(m.id)}">▶ modèle @${esc(m.compte)}</button>`:'')(REELS().find(r=>r.video===v.slug))}</small></span><span class="r" style="display:flex;gap:10px;align-items:center">${steps(v)}<button class="btn sm" data-vstep="${esc(v.slug)}">${v.statut===3?'Publier':'Étape suivante'}</button><button class="btn sm" data-delvideo="${esc(v.slug)}" aria-label="Supprimer l'idée">✕</button></span></div>`).join('')||'<p class="empty">Rien en préparation.</p>'}</div>
  </section>
  <section class="block"><div class="bh"><h2>Derniers inscrits</h2></div>
    <div class="lines">${S.leads.slice(0,8).map(l=>{const p=S.prospects.find(x=>x.id===l.prospect_id);return `<div class="line"><span class="l">${p?`<button data-open="${p.id}" style="font-weight:500">${esc(p.prenom)}</button>`:esc(l.email||l.tel||'?')}<small>${fmtS(l.created_at.slice(0,10))} · via « ${esc(videoT(l.slug))} »</small></span><span class="r">${p?stPill(p.etape):''}</span></div>`}).join('')||'<p class="empty">Pas encore d\'inscrit.</p>'}</div>
  </section>`;
}
// Dernière séance : lue dans LEGACY OS si l'athlète y est relié ; sinon bouton manuel (gardé tant que LEGACY OS n'est pas relié).
function osCell(a,m){
  if(!OS.code)return `<button class="btn sm" data-seance="${a.id}" title="Séance faite aujourd'hui">${m?'✓ séance auj.':'✓ auj.'}</button>`;
  if(!OS.liste)return '';
  const o=osDe(a);
  return o?`<button class="oslink" data-oslink="${a.id}" title="Changer l'athlète LEGACY OS">OS · ${esc(o.prenom)}</button>`:`<button class="btn sm" data-oslink="${a.id}">Relier</button>`;
}
// Athlètes présents dans LEGACY OS mais pas encore dans QG : ajoutés en une touche (déjà reliés).
const osCaches=()=>(S.reg.os_caches||[]).map(norm); // comptes LEGACY OS qui ne sont pas des athlètes (lui, sa copine…) : masqués de « pas encore ici »
const osManquants=()=>(OS.liste||[]).filter(x=>!osCaches().includes(norm(x.prenom))&&!S.athletes.some(a=>{const o=osDe(a);return o&&norm(o.prenom)===norm(x.prenom)}));
function osImport(){
  if(!OS.code)return `<div class="bh" style="margin-top:22px"><h2 class="t">Tes athlètes LEGACY OS</h2><span class="sub">relie LEGACY OS pour les retrouver ici en une touche</span><span class="right"><button class="btn sm primary" data-oscode>Relier LEGACY OS</button></span></div>`;
  if(!OS.liste)return OS.busy?'<p class="empty" style="margin-top:18px">Lecture de LEGACY OS…</p>':'';
  const m=osManquants();if(!m.length)return '';
  return `<div class="bh" style="margin-top:22px"><h2 class="t">Dans LEGACY OS, pas encore ici</h2><span class="sub">${m.length} athlète${m.length>1?'s':''} · ajoute-les, puis touche leur nom pour mettre l'offre et les dates</span><span class="right"><button class="btn sm primary" data-osimportall>Tout ajouter</button></span></div>
  <div class="lines">${m.map(x=>`<div class="line"><span class="l">${esc(x.prenom)}<small>LEGACY OS</small></span><span class="r quick">${S.athletes.length?`<button class="btn sm" data-osrelier="${esc(x.prenom)}" title="C'est un athlète déjà dans la liste sous un autre nom">C'est…</button>`:''}<button class="btn sm" data-osmasque="${esc(x.prenom)}" title="Ce n'est pas un athlète (toi, un proche…)">Masquer</button><button class="btn sm" data-osimport="${esc(x.prenom)}">Ajouter</button></span></div>`).join('')}</div>`;
}
async function osAjouter(liste){
  const l={...osLiens()};
  for(const x of liste){const r=await ins('athletes',{prenom:x.prenom,offre:x.offre||null,prix:x.prix||0,debut:x.debut||null,fin:x.fin||null});S.athletes.push(r);l[r.id]=x.os}
  await setReg('os_liens',l);render();await osSync(true);
}
const offreTxt=a=>{const x=mensuelDe(a);if(x&&x.plan){const np=planNbPaye(x);return `${a.offre?esc(a.offre)+' · ':''}<span style="color:var(--green)">${np}/${x.plan.length} payé${np>1?'s':''} · reste ${eur(planReste(x))}</span>`}return x?`${a.offre?esc(a.offre)+' · ':''}<span style="color:var(--green)">${eur(montantMois(x,MOIS))}/mois</span>`:esc(a.offre||'')};
// Athlètes : téléphone (fiche prospect d'origine, sinon noté dans reglages.ath_tel), records lus dans LEGACY OS, renouvellement en attente
const athTel=a=>(S.reg.ath_tel||{})[a.id]||((S.prospects.find(p=>p.id===a.prospect_id)||{}).tel)||'';
const athRec=a=>(S.reg.os_records||{})[a.id]||[];
const recTxt=a=>athRec(a).map(x=>`<span class="rec"><b>${esc(x.e)}</b> ${String(x.v).replace('.',',')} kg${x.g>0?` <i>+${String(x.g).replace('.',',')}</i>`:''}</span>`).join('');
const athMsg=a=>`Salut ${prenom(a.prenom)}, pas vu de séance passer depuis ${rel(a.derniere_seance).replace('il y a ','')} : tout va bien ? Dis-moi si on doit adapter ta semaine.`;
// Données client (qg-v47, 06/12) : les colonnes de son Sheet de suivi clients, dans l'onglet Athlètes.
// reglages.ath_infos[id] = {contact, closing, canal, persona, age, ville, objectif, contrat, statut, raison, enc, ca, nb} ; case vide = calculé par le QG
const athInfos=()=>S.reg.ath_infos||{};
const CANAUX=['Outbound Insta','Inbound Insta','YouTube','Vidéo prépa','Bouche-à-oreille','Ads','Présentiel'];
const PERSONAS=()=>S.reg.personas||['1re compète','Compétiteur','Débutant motivé',"Physique d'abord",'Étudiant 18-21'];
const STATUTS=['En cours','Renouvelé','Non renouvelé','Arrêt anticipé'];
let athVue=(()=>{try{return localStorage.qgAthVue||'suivi'}catch(_){return 'suivi'}})();
const nomN=x=>String(x||'').trim().toLowerCase();
function ventesAth(a){return S.ventes.filter(v=>(a.prospect_id&&v.prospect_id)?v.prospect_id===a.prospect_id:nomN(v.prenom)===nomN(a.prenom))}
const plein=v=>v!==undefined&&v!==null&&v!=='';
function athData(a){
  const I=athInfos()[a.id]||{},p=a.prospect_id&&S.prospects.find(x=>x.id===a.prospect_id),ig=p&&igDe(p);
  const V=ventesAth(a).sort((x,y)=>String(x.date).localeCompare(String(y.date)));
  const contact=I.contact||(ig&&ig.fait_le)||(p&&p.created_at?p.created_at.slice(0,10):null);
  const closing=I.closing||(V[0]&&V[0].date)||a.debut||null;
  const canalA=p?(p.source==='ig'?(ig?'Outbound Insta':'Inbound Insta'):p.source==='yt'?'YouTube':p.source==='prepa'?'Vidéo prépa':p.source==='bao'?'Bouche-à-oreille':''):'';
  const encA=V.reduce((t,v)=>t+(+v.montant||0),0),pl=planDe(a);
  const nbA=Math.max(1,V.filter(v=>!/^(Paiement ([2-9]|\d\d)\/|Paiement \d+\/\d+ · acompte|Mensualité)/.test(v.offre||'')).length);
  const enc=plein(I.enc)?+I.enc:encA, nb=+I.nb>0?+I.nb:nbA;
  const caA=pl?encA+planReste(pl):Math.max(encA,+a.prix||0), ca=plein(I.ca)?+I.ca:caA;
  const enCours=!a.fin||diff(a.fin)>=0;
  const statut=I.statut||(enCours?(nb>1?'Renouvelé':'En cours'):(nb>1?'Renouvelé':'Non renouvelé'));
  return {I,p,contact,closing,delai:contact&&closing?Math.max(0,Math.round((new Date(closing+'T12:00:00')-new Date(contact+'T12:00:00'))/864e5)):null,
    canal:I.canal||canalA,canalA,persona:I.persona||'',age:I.age||'',ville:I.ville||'',objectif:I.objectif||(p&&p.objectif)||'',objectifA:(p&&p.objectif)||'',
    contrat:I.contrat||a.offre||'',enc,encA,ca,caA,nb,nbA,statut,enCours,raison:I.raison||''};
}
const fmtD=x=>x?new Date(x+'T12:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'2-digit',year:'2-digit'}):'—';
function statutTag(d){const k=d.statut;const c=k==='Arrêt anticipé'?'bad':k==='Non renouvelé'?'warn':k==='Renouvelé'?'up':'blue';return `<span class="tag ${c}">${esc(k)}${k==='Renouvelé'&&d.enCours?' · en cours':''}${d.raison&&k!=='Renouvelé'?' · '+esc(d.raison):''}</span>`}
// paiement attendu ce mois-ci pour cet athlète (paiement en plusieurs fois ou au mois) : bouton « Reçu » direct
function recuBtn(a){const d=duMois().find(x=>x.a.id===a.id);if(!d)return '';return d.paye?`<span class="tag up">${eur(d.m)} reçu</span>`:`<button class="btn sm primary" data-recu="${a.id}" data-mo="${d.mo}" title="${esc(eur(d.m)+' attendu le '+fmtS(d.dt))}">Reçu ${eur(d.m)}</button>`}
function vAthDonnees(rows){
  const D=rows.map(a=>({a,d:athData(a)})),tE=D.reduce((t,x)=>t+x.d.enc,0),tC=D.reduce((t,x)=>t+x.d.ca,0),n=D.length||1;
  const vide='<span style="color:var(--dim)">—</span>';
  return `<div class="tw tw-d"><table class="tdon"><thead><tr><th>Athlète</th><th>1er contact</th><th>Signé le</th><th>Canal</th><th>Avatar</th><th class="r">Âge</th><th>Ville</th><th>Objectif</th><th>Contrat</th><th class="r">Encaissé</th><th class="r">Signé (CA)</th><th>Statut</th><th></th></tr></thead><tbody>${D.map(({a,d})=>`<tr><td><span class="who"><span class="av g">${ini(a.prenom)}</span><button class="name" data-athinfo="${a.id}" title="Remplir ses données">${esc(a.prenom)}</button></span></td><td class="num">${fmtD(d.contact)}</td><td class="num">${fmtD(d.closing)}${d.delai!==null?`<small style="display:block;color:var(--dim)">${d.delai} j après</small>`:''}</td><td>${d.canal?esc(d.canal):vide}</td><td>${d.persona?`<span class="tag violet">${esc(d.persona)}</span>`:`<button class="btn sm" data-athinfo="${a.id}">Choisir</button>`}</td><td class="r num">${d.age?esc(d.age):vide}</td><td>${d.ville?esc(d.ville):vide}</td><td class="wrap">${d.objectif?esc(d.objectif):vide}</td><td class="wrap">${d.contrat?esc(d.contrat):vide}<small style="display:block;color:var(--dim)">${d.nb} contrat${d.nb>1?'s':''}</small></td><td class="r num" style="color:var(--green);font-weight:600">${eur(d.enc)}</td><td class="r num">${eur(d.ca)}</td><td>${statutTag(d)}</td><td class="r"><span class="quick" style="justify-content:flex-end">${recuBtn(a)}<button class="btn sm" data-addvente="${a.id}">+ Paiement</button></span></td></tr>`).join('')||'<tr><td colspan="13" class="empty">Aucun athlète pour l\'instant.</td></tr>'}</tbody>${D.length?`<tfoot><tr><td colspan="9" style="color:var(--muted)">Total · ${D.length} athlète${D.length>1?'s':''} · en moyenne ${eur(Math.round(tE/n))} encaissés par athlète</td><td class="r num" style="color:var(--green);font-weight:600">${eur(tE)}</td><td class="r num">${eur(tC)}</td><td colspan="2"></td></tr></tfoot>`:''}</table></div>
  <p class="empty" style="margin-top:10px">Le QG remplit tout seul ce qu'il connaît (fiche prospect, Prospection Insta, paiements). Clique sur un prénom pour compléter l'avatar, l'âge, la ville ou corriger une case.</p>`;
}
function athActs(a,court){
  const r=a.fin?diff(a.fin):null,s=a.derniere_seance?diff(a.derniere_seance):null,rn=RENOUV()[a.id];
  return `${s!==null&&s<=-5?`<button class="btn sm" data-athwa="${a.id}">${ICON.wa} ${court?'':'Relancer'}</button>`:''}${rn?`<span class="tag warn">lien envoyé ${fmtS(rn.le)}</span><button class="btn sm primary" data-renrecu="${a.id}">Paiement reçu</button><button class="btn sm" data-renann="${a.id}" title="Annuler le renouvellement">✕</button>`:r!==null&&r<=14?`<button class="btn sm" data-renew="${a.id}">Renouveler</button>`:''}<button class="btn sm" data-delath="${a.id}" aria-label="Supprimer ${esc(a.prenom)}" title="Supprimer">✕</button>`;
}
function vAth(){
  const rows=[...S.athletes].sort((a,b)=>(a.fin||'9').localeCompare(b.fin||'9'));
  return `<div class="kpis"><div class="kpi"><span class="lab">Athlètes coachés</span><span class="val">${num(S.athletes.length)}</span></div><div class="kpi"><span class="lab">Fin d'offre sous 14 j<span class="tag warn">à renouveler</span></span><span class="val">${num(S.athletes.filter(a=>a.fin&&diff(a.fin)<=14).length)}</span></div><div class="kpi"><span class="lab">Sans séance depuis 5 j<span class="tag bad">à relancer</span></span><span class="val">${num(S.athletes.filter(a=>a.derniere_seance&&diff(a.derniere_seance)<=-5).length)}</span>${OS.code?'':'<span class="sub">relie LEGACY OS dans Réglages</span>'}</div><div class="kpi"><span class="lab">Valeur des offres en cours</span><span class="val">${num(S.athletes.reduce((s,a)=>s+(mensuelDe(a)&&!planDe(a)?0:(a.prix||0)),0),' €')}</span>${totMensuel()?`<span class="sub">+ ${eur(totMensuel())} par mois (mensuels)</span>`:''}</div></div>
  <section class="block"><div class="bh"><h2 class="t">Athlètes</h2><span class="sub">${OS.code?'LEGACY OS · '+(OS.busy?'lecture…':OS.t?'lu '+relT(OS.t):'pas encore lu'):''}</span><span class="right quick">${OS.code?`<button class="btn sm" data-ossync ${OS.busy?'disabled':''}>Actualiser</button>`:''}<button class="btn sm" data-addath>+ Athlète</button></span></div>
  <div class="cvue" role="tablist" aria-label="Affichage" style="margin-bottom:12px"><button role="tab" aria-selected="${athVue!=='donnees'}" class="${athVue!=='donnees'?'on':''}" data-athvue="suivi">Suivi</button><button role="tab" aria-selected="${athVue==='donnees'}" class="${athVue==='donnees'?'on':''}" data-athvue="donnees">Données clients</button></div>
  ${athVue==='donnees'?vAthDonnees(rows)+osImport()+'</section>':`<div class="tw"><table><thead><tr><th>Athlète</th><th>Offre · dates de paiement</th><th>Début → fin</th><th class="r">Reste</th><th>Dernière séance</th><th>Records (1RM estimé · progression)</th><th></th></tr></thead><tbody>${rows.map(a=>{const r=a.fin?diff(a.fin):null,s=a.derniere_seance?diff(a.derniere_seance):null;return `<tr><td><span class="who"><span class="av g">${ini(a.prenom)}</span><button class="name" data-editath="${a.id}" title="Modifier">${esc(a.prenom)}</button></span></td><td>${offreTxt(a)}${echHTML(a)}${recuBtn(a)?`<span class="quick" style="margin-top:6px">${recuBtn(a)}</span>`:''}</td><td class="num date">${a.debut?fmtD(a.debut):`<button class="btn sm" data-editath="${a.id}">Début ?</button>`}<small style="display:block;color:var(--dim)">${a.fin?'→ '+fmtD(a.fin):'sans fin'}</small></td><td class="r">${r===null?'—':`<span class="tag ${r<=7?'bad':r<=14?'warn':'up'}">${r} j</span>`}</td><td style="color:${s!==null&&s<=-5?'var(--red)':'var(--muted)'}">${a.derniere_seance?rel(a.derniere_seance):'—'} ${osCell(a)}</td><td class="recs">${recTxt(a)||'<span style="color:var(--dim)">—</span>'}</td><td class="r"><span class="quick" style="justify-content:flex-end">${athActs(a)}</span></td></tr>`}).join('')||'<tr><td colspan="7" class="empty">Aucun athlète pour l\'instant.</td></tr>'}</tbody></table></div>
  <div class="mlist">${rows.map(a=>`<div class="mrow"><button class="t" data-editath="${a.id}">${esc(a.prenom)}</button><span class="e">${a.fin?`<span class="tag ${diff(a.fin)<=7?'bad':diff(a.fin)<=14?'warn':'up'}">J-${diff(a.fin)}</span>`:''}</span><span class="s">${offreTxt(a)||'offre à préciser'} · séance ${a.derniere_seance?rel(a.derniere_seance):'—'}</span><span class="p quick">${recuBtn(a)}${osCell(a,1)}${athActs(a,1)}</span><span class="echl"><small>${a.debut?'Début '+fmtD(a.debut):'Début à noter'}${a.fin?' → '+fmtD(a.fin):''}${planDe(a)&&mensuelDe(a)?' · reste '+eur(planReste(planDe(a))):''}</small>${echHTML(a)}</span></div>`).join('')||'<p class="empty">Aucun athlète pour l\'instant.</p>'}</div>${osImport()}</section>`}`;
}
// Frais Stripe (Europe) : 1,5 % + 0,25 € par paiement par carte
const fraisV=v=>v.mode==='stripe'?Math.round((v.montant*0.015+0.25)*100)/100:0;
const eur2=n=>(+n||0).toLocaleString('fr-FR',{minimumFractionDigits:0,maximumFractionDigits:2})+' €';
// Prévision du mois : déjà encaissé + R1/R2 en cours × chances + mensualités pas encore reçues + renouvellements envoyés
const RENOUV=()=>S.reg.renouv||{};
function prevision(){
  const pipe=open_().filter(p=>R1R2.includes(p.etape)).reduce((s,p)=>s+p.montant*chance(p)/100,0);
  const mens=duMois().filter(x=>!x.paye).reduce((s,x)=>s+x.m,0);
  const ren=Object.values(RENOUV()).reduce((s,r)=>s+(+r.prix||0)*BASE.r2/100,0);
  return {tot:Math.round(encMois()+pipe+mens+ren),pipe:Math.round(pipe),mens,ren:Math.round(ren)};
}
// D'où vient l'argent : la source du prospect signé ; sinon les athlètes déjà là (renouvellements, mensualités)
function srcVente(v){const p=v.prospect_id&&S.prospects.find(x=>x.id===v.prospect_id);if(p&&SRC[p.source])return SRC[p.source].t;return /^(Mensualité|Renouvellement)/.test(v.offre||'')?'Athlètes déjà coachés':'Autre'}
function vVentes(){
  const enc=encMois(), rows=[...S.ventes].sort((a,b)=>b.date.localeCompare(a.date));
  const tot12=hist12().reduce((s,x)=>s+x.v,0), fr=S.ventes.filter(v=>v.date.slice(0,7)===MOIS).reduce((s,v)=>s+fraisV(v),0), pv=prevision();
  const an=S.ventes.filter(v=>diff(v.date)>-366),src={};an.forEach(v=>{const k=srcVente(v);src[k]=(src[k]||0)+v.montant});
  const SR=Object.entries(src).sort((a,b)=>b[1]-a[1]),smx=Math.max(1,...SR.map(x=>x[1]));
  return `<div class="kpis"><div class="kpi"><span class="lab">Encaissé ce mois<span class="tag up">${Math.min(100,Math.round(enc/OBJ()*100))} %</span></span><span class="val">${num(enc,' €')}</span><span class="sub">objectif ${eur(OBJ())}${fr?' · '+eur2(enc-fr)+' après frais Stripe':''}</span></div><div class="kpi"><span class="lab">Prévision du mois<span class="tag ${pv.tot>=OBJ()?'up':'warn'}">${Math.round(pv.tot/OBJ()*100)} %</span></span><span class="val">${num(pv.tot,' €')}</span><span class="sub">${[pv.pipe?eur(pv.pipe)+' d\'appels en cours':'',pv.mens?eur(pv.mens)+' de mensualités':'',pv.ren?eur(pv.ren)+' de renouvellements':''].filter(Boolean).join(' · ')||'rien en cours'}</span></div><div class="kpi"><span class="lab">Sur 12 mois</span><span class="val">${num(tot12,' €')}</span>${S.ventes.some(v=>v.mode==='stripe'&&diff(v.date)>-366)?`<span class="sub">dont ${eur2(an.reduce((s,v)=>s+fraisV(v),0))} de frais Stripe</span>`:''}</div><div class="kpi"><span class="lab">Panier moyen</span><span class="val">${num(S.ventes.length?Math.round(S.ventes.reduce((s,v)=>s+v.montant,0)/S.ventes.length):0,' €')}</span></div></div>
  ${SR.length?`<section class="block"><div class="bh"><h2 class="t">D'où vient l'argent</h2><span class="sub">12 mois</span></div><div class="lines" style="max-width:640px">${SR.map(([k,n],i)=>`<div class="line"><span class="l">${esc(k)}</span><span class="r num">${eur(n)} · ${Math.round(n/an.reduce((s,v)=>s+v.montant,0)*100)} %</span><span class="meter"><i class="${i?'':'hot'}" style="width:${n/smx*100}%"></i></span></div>`).join('')}</div></section>`:''}
  <section class="block"><div class="bh"><h2 class="t">Mensualités · ${nomMois(MOIS)}</h2><span class="sub">${duMois().length?eur(totMensuel())+' par mois · '+duMois().filter(d=>d.paye).length+' reçue'+(duMois().filter(d=>d.paye).length>1?'s':'')+' sur '+duMois().length:'anciens athlètes payés au mois'}</span></div>${mensuelsBlock(false)}</section>
  <section class="block"><div class="bh"><h2 class="t">Paiements</h2><span class="right"><button class="btn sm" data-addvente>+ Noter un paiement</button></span></div>
  <div class="tw"><table><thead><tr><th>Date</th><th>Athlète</th><th>Offre</th><th>Mode</th><th class="r">Montant</th><th>Facture</th></tr></thead><tbody>${rows.map(v=>`<tr><td class="num date">${fmtS(v.date)}</td><td class="name">${esc(v.prenom)}</td><td>${esc(v.offre||'')}</td><td><span class="pill ${v.mode==='stripe'?'src-ig':'st-nouveau'}">${esc(v.mode)}</span></td><td class="r num">${eur(v.montant)}${fraisV(v)?`<small style="display:block;color:var(--dim)">−${eur2(fraisV(v))}</small>`:''}</td><td><span class="quick">${v.facture?'<span class="tag up">Envoyée</span>':`<button class="btn sm" data-fact="${v.id}">Marquer envoyée</button>`}<button class="btn sm" data-delvente="${v.id}" aria-label="Supprimer ce paiement" title="Supprimer">✕</button></span></td></tr>`).join('')||'<tr><td colspan="6" class="empty">Aucun paiement noté.</td></tr>'}</tbody></table></div>
  <div class="mlist">${rows.map(v=>`<div class="mrow"><span class="t">${esc(v.prenom)}</span><span class="e num">${eur(v.montant)}</span><span class="s">${fmtS(v.date)} · ${esc(v.offre||'')} · ${esc(v.mode)}</span><span class="p quick">${v.facture?'<span class="tag up">Facture envoyée</span>':`<button class="btn sm" data-fact="${v.id}">Facture envoyée</button>`}<button class="btn sm" data-delvente="${v.id}" aria-label="Supprimer ce paiement" title="Supprimer">✕</button></span></div>`).join('')||'<p class="empty">Aucun paiement noté.</p>'}</div></section>`;
}
// Agenda (qg-v55) : catégories en couleur, ligne « Journée » (plusieurs choses, plusieurs jours), répétition,
// cliquer-tirer pour créer, glisser pour déplacer, tirer le bas pour allonger, copier-coller, dupliquer, copier la semaine ; téléphone = un jour à la fois
let agMode='semaine',mo=0;try{agMode=localStorage.getItem('qg_agmode')||'semaine'}catch(_){}
const H0=7,H1=23,HPX=52;
const mins=h=>{const [a,b]=String(h||'0:0').split(':').map(Number);return a*60+(b||0)};
const hhmm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const PAL=['#f05252','#f0803c','#f5b83d','#7fb842','#2fb58a','#38b6d8','#4a7ff0','#9a7cf0','#e86aa0','#9a9a94'];
const CAT0=[{id:'meet',n:'Appels R1 / R2',c:'#4a7ff0'},{id:'seance',n:'Séance',c:'#7fb842'},{id:'prospection',n:'Prospection',c:'#f0803c'},{id:'contenu',n:'Contenu',c:'#e86aa0'},{id:'cours',n:'Cours co',c:'#9a7cf0'},{id:'task',n:'Tâche',c:'#f5b83d'},{id:'perso',n:'Perso',c:'#9a9a94'},{id:'anniv',n:'Anniversaires',c:'#f05252'}];
const GCAT={id:'gg',n:'Google Agenda',c:'#5a5a66'};
const CATS=()=>Array.isArray(S.reg.ag_cats)&&S.reg.ag_cats.length?S.reg.ag_cats:CAT0;
const catOf=e=>{const L=CATS();if(e.g)return e.cal?(L.find(c=>c.id==='meet')||GCAT):GCAT;const k=e.k==='task'&&e.kind==='prosp'?'prospection':e.k==='task'&&e.kind==='reel'?'contenu':e.k;return L.find(c=>c.id===k)||L.find(c=>c.id==='task')||L[0]||GCAT};
let agOff=new Set();try{agOff=new Set(JSON.parse(localStorage.getItem('qg_agoff')||'[]'))}catch(_){}
const vis=e=>!agOff.has(catOf(e).id);
// catégorie par défaut : la dernière utilisée pour un créneau à l'heure (jamais « Anniversaires »), « Perso » pour une journée entière
const agLast=jour=>{const ok=k=>k&&k!=='anniv'&&CATS().some(c=>c.id===k);if(jour&&ok('perso'))return 'perso';try{const k=localStorage.getItem('qg_aglast');if(ok(k))return k}catch(_){}return ok('seance')?'seance':CATS()[0].id};
// la catégorie se devine au titre (tant que tu n'en as pas choisi une toi-même)
const devine=t=>{t=norm(t);const k=/prospect|\bdms?\b/.test(t)?'prospection':/seance|entrainement|training|muscu/.test(t)?'seance':/\br[12]\b|appel|call|visio|\bmeet\b/.test(t)?'meet':/reel|video|script|tournage|montage|ytb|youtube|story/.test(t)?'contenu':/\bcours\b/.test(t)?'cours':/anniv/.test(t)?'anniv':'';return CATS().some(c=>c.id===k)?k:''};
// réservation Calendly encore libre : « Keran and Richard_lgcy » devient « R1 · Keran » (affichage seulement)
const titre=e=>e.g&&e.cal?'R1 · '+calNom(e):e.t;
const JN=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];
const jourNom=x=>JN[new Date(x+'T12:00:00').getDay()];
const REPS=x=>[{v:'',t:'Ne se répète pas'},{v:'jour',t:'Tous les jours'},{v:'lunven',t:'Du lundi au vendredi'},{v:'semaine',t:`Chaque semaine (le ${jourNom(x)})`},{v:'an',t:`Chaque année (le ${fmtS(x)})`}];
const repT=e=>({jour:'tous les jours',lunven:'du lundi au vendredi',semaine:'chaque '+jourNom(e.d),an:'chaque année'})[e.rep]||'';
const onDay=(e,x)=>{if(e.rep){if(x<e.d||(e.rf&&x>e.rf)||(e.sauf||[]).includes(x))return false;const w=new Date(x+'T12:00:00').getDay();return e.rep==='jour'||(e.rep==='lunven'&&w>0&&w<6)||(e.rep==='semaine'&&w===new Date(e.d+'T12:00:00').getDay())||(e.rep==='an'&&x.slice(5)===e.d.slice(5))}return e.h?e.d===x:(x>=e.d&&x<=(e.df||e.d))};
const qgDay=x=>S.agenda.filter(e=>onDay(e,x)).map(e=>e.d===x?e:{...e,d:x,_o:e.d});
const dur=m=>{const h=Math.floor(m/60),r=Math.round(m%60);return h?h+' h'+(r?' '+String(r).padStart(2,'0'):''):r+' min'};
const ICR='<svg class="rp" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-label="se répète"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h16"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>';
const XP='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>';
// qg-v54 : les colonnes ne se partagent qu'entre événements qui se chevauchent (un événement seul garde toute la largeur)
function placer(evs){let L=[],grp=[],fin=-1;const clore=()=>{const n=Math.max(1,L.length);grp.forEach(e=>e._n=n);L=[];grp=[]};
  evs.forEach(e=>{const s=mins(e.h),f=Math.max(s+20,e.e&&mins(e.e)>s?mins(e.e):s+30);if(grp.length&&s>=fin){clore();fin=-1}let k=L.findIndex(x=>x<=s);if(k<0){k=L.length;L.push(f)}else L[k]=f;e._s=s;e._f=f;e._k=k;grp.push(e);fin=Math.max(fin,f)});clore();return evs}
const evAttrs=e=>e.g?`href="${esc(e.url||'#')}" target="_blank" rel="noopener"`:`data-ev="${e.id}" data-od="${e.d}"`;
const evTip=e=>[titre(e),e.h?`${e.h} → ${e.e||plus(e.h,30)}`:'Toute la journée'+(e.df&&e.df!==e.d&&!e.rep?` jusqu'au ${fmtJ(e.df)}`:''),e.rep?'Se répète '+repT(e):'',e.s&&!e.g?e.s:'',e.g?'Google Agenda':''].filter(Boolean).join('\n');
function chipT(e){const top=Math.max(0,(e._s-H0*60)/60*HPX),h=Math.max(20,(Math.min(e._f,H1*60)-Math.max(e._s,H0*60))/60*HPX-2),one=h<40,tag=e.g?'a':'button';
  return `<${tag} class="evc${e.g&&!e.cal?' gg':''}${one?' one':''}" ${evAttrs(e)} title="${esc(evTip(e))}" style="--c:${catOf(e).c};top:${top}px;height:${h}px;left:calc((100% - 14px) * ${e._k/e._n});width:calc((100% - 14px) / ${e._n} - 4px)">${one?`<span><b>${e.h}</b>${e.rep?ICR:''}${esc(titre(e))}</span>`:`<span class="tt">${e.rep?ICR:''}${esc(titre(e))}</span><small>${e.h} – ${e.e||plus(e.h,30)}${e.s&&!e.g?' · '+esc(e.s):''}</small>`}${e.g?'':'<i class="rz" aria-hidden="true"></i>'}</${tag}>`}
// ligne « Journée » : un événement sur plusieurs jours = une seule barre
function journee(days){const sp=[];days.forEach((x,i)=>dayEv(x).filter(e=>!e.h&&vis(e)).forEach(e=>{const key=(e.g?'g':'q')+e.id+(e.rep?'@'+x:'');const o=sp.find(s=>s.key===key&&s.b===i-1);if(o)o.b=i;else sp.push({key,e,a:i,b:i})}));
  return sp.map(s=>{const e=s.e,tag=e.g?'a':'button',suite=!e.rep&&(e.df||e.d)>days[6],avant=!e.rep&&e._o&&e._o<days[0];return `<${tag} class="evc jr${e.g?' gg':''}" ${evAttrs(e)} title="${esc(evTip(e))}" style="--c:${catOf(e).c};grid-column:${s.a+1} / span ${s.b-s.a+1}"><span>${avant?'← ':''}${e.rep&&e.rep!=='an'?ICR:''}${catOf(e).id==='anniv'?'🎂 ':''}${esc(titre(e))}${suite?' →':''}</span></${tag}>`}).join('')}
function vAgenda(){
  const mon=monday(wk);
  const days=Array.from({length:7},(_,i)=>{const x=new Date(mon);x.setDate(mon.getDate()+i);return iso(x)});
  const J=['lun','mar','mer','jeu','ven','sam','dim'];
  const nProp=days.reduce((a,x)=>a+propos(x).length,0);
  const sel=days.includes(selDay)?selDay:days[0];
  const dl=dayEv(sel).filter(vis);
  const moD=new Date(T0.getFullYear(),T0.getMonth()+mo,1);
  const tete=agMode==='mois'?`<button class="btn sm" data-mo="-1" aria-label="Mois précédent">‹</button><span class="num" style="min-width:120px;text-align:center;text-transform:capitalize">${moD.toLocaleDateString('fr-FR',{month:'long',year:'numeric'})}</span><button class="btn sm" data-mo="1" aria-label="Mois suivant">›</button>${mo?'<button class="btn sm" data-mo="0">Aujourd\'hui</button>':''}`
    :`<button class="btn sm" data-wk="-1" aria-label="Semaine précédente">‹</button><span class="num" style="min-width:120px;text-align:center">${fmtS(days[0])} → ${fmtS(days[6])}</span><button class="btn sm" data-wk="1" aria-label="Semaine suivante">›</button>${wk?'<button class="btn sm" data-wk="0">Aujourd\'hui</button>':''}`;
  // ton temps de la semaine, par catégorie (les rendez-vous Google perso ne comptent pas)
  const tps={};if(agMode==='semaine')days.forEach(x=>dayEv(x).filter(e=>e.h&&!(e.g&&!e.cal)).forEach(e=>{const c=catOf(e);tps[c.id]=(tps[c.id]||0)+Math.max(15,mins(e.e||plus(e.h,30))-mins(e.h))}));
  const tot=Object.values(tps).reduce((a,b)=>a+b,0);
  const cats=`<div class="agcats">${CATS().map(c=>`<button class="agcat ${agOff.has(c.id)?'off':''}" data-agcat="${c.id}" style="--c:${c.c}" aria-pressed="${!agOff.has(c.id)}" title="${agOff.has(c.id)?'Afficher':'Cacher'} « ${esc(c.n)} »"><i></i>${esc(c.n)}${tps[c.id]?` <b>${dur(tps[c.id])}</b>`:''}</button>`).join('')}<button class="btn sm" data-agcats>Catégories</button></div>${tot?`<div class="agbar" title="Ton temps cette semaine : ${dur(tot)}">${CATS().filter(c=>tps[c.id]).map(c=>`<i style="background:${c.c};flex:${tps[c.id]}"></i>`).join('')}</div>`:''}`;
  // grille de la semaine
  const nowM=new Date().getHours()*60+new Date().getMinutes();
  const grille=`<div class="wg"><div class="wgh"><span></span>${days.map((x,i)=>`<span class="${x===TODAY?'auj':''}">${J[i]} <b>${+x.slice(8)}</b></span>`).join('')}</div>
    <div class="wga"><span class="lab">Journée</span><div class="wgad" data-adw="${days[0]}" title="Clique pour ajouter quelque chose sur toute la journée">${journee(days)}</div></div>
    <div class="wgb" style="height:${(H1-H0)*HPX}px"><div class="wgt">${Array.from({length:H1-H0},(_,i)=>`<span style="top:${i*HPX}px">${H0+i} h</span>`).join('')}</div>
    ${days.map(x=>`<div class="wcol ${x===TODAY?'auj':''}" data-col="${x}">${x===TODAY&&nowM>H0*60&&nowM<H1*60?`<i class="now" style="top:${(nowM-H0*60)/60*HPX}px"></i>`:''}${placer(dayEv(x).filter(e=>e.h&&vis(e))).map(chipT).join('')}</div>`).join('')}</div></div>`;
  // mois
  const m0=new Date(moD);m0.setDate(1-((moD.getDay()+6)%7));
  const nbS=Math.ceil((((moD.getDay()+6)%7)+new Date(moD.getFullYear(),moD.getMonth()+1,0).getDate())/7);
  const mois=`<div class="mg"><div class="mgh">${J.map(j=>`<span>${j}</span>`).join('')}</div><div class="mgb">${Array.from({length:nbS*7},(_,i)=>{const x=new Date(m0);x.setDate(m0.getDate()+i);const di=iso(x),ev=dayEv(di).filter(vis);return `<button class="mday ${x.getMonth()!==moD.getMonth()?'out':''} ${di===TODAY?'auj':''}" data-mday="${di}"><b>${x.getDate()}</b>${ev.slice(0,3).map(e=>`<span class="${e.g?'gg':''}" style="--c:${catOf(e).c}">${e.h?e.h+' ':''}${esc(titre(e))}</span>`).join('')}${ev.length>3?`<small>+${ev.length-3}</small>`:''}</button>`}).join('')}</div></div>`;
  const nCop=S.agenda.filter(e=>e.d>=days[0]&&e.d<=days[6]&&!e.rep&&!e.auto&&!e.pid).length;
  return `<section class="block"><div class="bh"><h2 class="t">Agenda</h2>${gBadge()}
    <span class="right"><span class="seg2"><button class="${agMode==='semaine'?'on':''}" data-agmode="semaine">Semaine</button><button class="${agMode==='mois'?'on':''}" data-agmode="mois">Mois</button></span>${tete}</span></div>
    <div class="wkhead"><button class="btn sm primary" data-addev>+ Ajouter</button><button class="btn sm" data-dictee>${ICON.mic} Dicter</button>${AGCLIP&&agMode==='semaine'?`<span class="mob-only quick"><button class="btn sm" data-colljour>Coller « ${esc(AGCLIP.t.length>18?AGCLIP.t.slice(0,17)+'…':AGCLIP.t)} » ${fmtJ(sel)}</button><button class="btn sm" data-clipx aria-label="Oublier le créneau copié">✕</button></span>`:''}${agMode==='semaine'&&nCop?'<button class="btn sm" data-cpsem title="Recopie les créneaux de cette semaine (sauf rendez-vous prospects et créneaux qui se répètent déjà) sur la semaine suivante">Copier sur la semaine suivante</button>':''}${agMode==='semaine'&&nProp?`<button class="btn sm" data-accall>Remplir ma semaine · ${nProp} plage${nProp>1?'s':''}</button>`:''}${agMode==='semaine'&&days.some(x=>S.agenda.some(e=>e.d===x&&e.auto))?'<button class="btn sm" data-clrauto>Retirer les plages auto</button>':''}</div>
    ${cats}
    ${agMode==='mois'?mois:`<div class="strip">${days.map((x,i)=>`<button class="${x===sel?'sel':''} ${x===TODAY?'today':''}" data-day="${x}">${J[i]}<b>${+x.slice(8)}</b>${dayEv(x).some(vis)?'<i></i>':''}</button>`).join('')}</div>
    ${grille}
    <div class="dayview"><div class="agenda">${dl.length?dl.map(e=>`<div class="ev${e.g&&!e.cal?' gg':''}" style="--c:${catOf(e).c}"><span class="h">${e.h||'Journée'}</span><span class="bar"></span><span style="min-width:0"><span class="t">${e.rep?ICR:''}${catOf(e).id==='anniv'?'🎂 ':''}${esc(titre(e))}</span><br><span class="s">${[e.h?'jusqu\'à '+(e.e||plus(e.h,30)):'',!e.h&&!e.rep&&e.df&&e.df!==e.d?'jusqu\'au '+fmtJ(e.df):'',e.rep?repT(e):'',e.g?'Google Agenda':e.s].filter(Boolean).map(esc).join(' · ')}</span></span>${e.g?`<a class="btn sm" href="${esc(e.url||'#')}" target="_blank" rel="noopener">Google</a>`:`<span class="quick">${e.meet?`<a class="btn sm" href="${esc(e.meet)}" target="_blank" rel="noopener">Meet</a>`:''}${e.pid?`<button class="btn sm" data-open="${e.pid}">Fiche</button>`:''}<button class="btn sm" data-ev="${e.id}" data-od="${e.d}" aria-label="Ouvrir « ${esc(e.t)} »">…</button></span>`}</div>`).join(''):`<p class="empty">Rien ce jour-là.</p>`}</div></div>`}
  </section>`;
}
// ---------- bulle de l'agenda : détail d'un créneau, création rapide, « ce jour-là ou toute la série » ----------
let AGCLIP=null,AGHOV=null,agNoClick=0,AGPOPEV=null,AGB=null,AGSERIE=null,AGCATS=null,AGD=null;
const srcEv=id=>S.agenda.find(x=>x.id===id);
function pop(){let p=$('agpop');if(!p){p=document.createElement('div');p.id='agpop';p.className='agpop';p.setAttribute('role','dialog');document.body.appendChild(p)}return p}
function popOpen(html,r){const p=pop();p.innerHTML=html;p.classList.add('on');const mob=innerWidth<860;p.classList.toggle('mob',mob);
  if(mob){p.style.left=p.style.top=''}else{const w=p.offsetWidth,h=p.offsetHeight;let x=r?(r.meme?r.left:r.right+10):(innerWidth-w)/2,y=r?r.top:(innerHeight-h)/3;if(r&&!r.meme&&x+w>innerWidth-12)x=Math.max(12,r.left-w-10);x=Math.min(Math.max(12,x),innerWidth-w-12);y=Math.min(Math.max(12,y),innerHeight-h-12);p.style.left=x+'px';p.style.top=y+'px'}
  const f=p.querySelector('[autofocus]');if(f)setTimeout(()=>f.focus(),0)}
function popClose(){const p=$('agpop');if(p&&p.classList.contains('on')){p.classList.remove('on');p.innerHTML=''}AGPOPEV=null;AGB=null;document.querySelectorAll('.agghost').forEach(g=>g.remove())}
function evPop(id,od,el){const s=srcEv(id);if(!s)return;const e={...s,d:od||s.d},c=catOf(e);AGPOPEV={id,od:e.d};
  popOpen(`<div class="aph"><i style="background:${c.c}"></i><div><b>${esc(titre(e))}</b><small>${fmtL(e.d)} · ${e.h?`${e.h} → ${e.e||plus(e.h,30)}`:'toute la journée'+(s.df&&!s.rep&&s.df!==s.d?` jusqu'au ${fmtL(s.df)}`:'')}</small>${s.rep?`<small>${ICR} se répète ${repT(s)}${s.rf?` jusqu'au ${fmtS(s.rf)}`:''}</small>`:''}<small>${esc(c.n)}${e.s?' · '+esc(e.s):''}</small></div><button class="ic" data-popx aria-label="Fermer">${XP}</button></div>
  <div class="apb">${e.meet?`<a class="btn sm" href="${esc(e.meet)}" target="_blank" rel="noopener">Meet</a>`:''}${e.pid?`<button class="btn sm" data-open="${e.pid}">Fiche</button>`:''}<button class="btn sm" data-evedit="${id}" data-od="${e.d}">Modifier</button><button class="btn sm" data-evdup="${id}" data-od="${e.d}">Dupliquer</button><button class="btn sm" data-evcopy="${id}" title="Puis clique dans l'agenda → « Coller ici » (ou ⌘V)">Copier</button><button class="btn sm" data-evdel="${id}" data-od="${e.d}" style="color:var(--red)">Supprimer</button></div>`,el&&el.getBoundingClientRect())}
function choixSerie(quoi,one,all,r){AGSERIE={one,all};const pp=$('agpop');if(pp&&pp.classList.contains('on')){const b=pp.getBoundingClientRect();r={left:b.left,top:b.top,right:b.right,meme:1}}popOpen(`<div class="aph"><div><b>${quoi}</b><small>Cet événement se répète.</small></div><button class="ic" data-popx aria-label="Annuler">${XP}</button></div><div class="apb col"><button class="btn sm" data-serie="one">Seulement ce jour-là</button><button class="btn sm" data-serie="all">Toute la série</button><button class="btn sm" data-popx>Annuler</button></div>`,r)}
function bulle(d,h,e,jour,r,t){const k=agLast(jour);AGB={d,h,e,k,auto:true,r};
  popOpen(`<form class="qb" id="qbf"><div class="qbh"><b>${fmtL(d)}</b>${jour?'<span class="sub">toute la journée</span>':`<span class="qbt"><input class="inp" type="time" id="qb-h" value="${h}" aria-label="Début"><span>→</span><input class="inp" type="time" id="qb-e" value="${e}" aria-label="Fin"></span>`}<button type="button" class="ic" data-popx aria-label="Fermer">${XP}</button></div>
  <input class="inp" id="qb-t" placeholder="${jour?'Anniversaire de…, chez Coline…':'Séance, appel, réel…'}" autocomplete="off" value="${esc(t||'')}" autofocus>
  <div class="qbc" role="group" aria-label="Catégorie">${CATS().map(c=>`<button type="button" class="agcat ${c.id===k?'sel':''}" data-qbk="${c.id}" style="--c:${c.c}"><i></i>${esc(c.n)}</button>`).join('')}</div>
  <div class="qbo"><label class="chk"><input type="checkbox" id="qb-j" ${jour?'checked':''}><span>Toute la journée</span></label><select class="inp" id="qb-r" aria-label="Répéter">${REPS(d).map(o=>`<option value="${o.v}">${esc(o.t)}</option>`).join('')}</select></div>
  ${AGCLIP?`<button type="button" class="btn sm qbp" data-qbpaste>Coller « ${esc(AGCLIP.t)} » ici</button>`:''}
  <div class="qbf"><button type="button" class="btn sm" data-qbmore>Plus d'options</button><button type="submit" class="btn sm primary">Enregistrer</button></div></form>`,r);
  $('qbf').addEventListener('submit',ev=>{ev.preventDefault();bulleOk()});
  $('qb-t').addEventListener('input',ev=>{if(!AGB||!AGB.auto)return;const g=devine(ev.target.value);if(g&&g!==AGB.k)qbSel(g)});
  $('qb-j').addEventListener('change',ev=>{const t=$('qb-t').value,B=AGB;bulle(B.d,B.h||'18:00',B.e||'19:00',ev.target.checked,B.r,t);if(!B.auto){AGB.auto=false;qbSel(B.k)}else{const g=devine(t);if(g)qbSel(g)}})}
function qbSel(k){if(!AGB)return;AGB.k=k;document.querySelectorAll('[data-qbk]').forEach(b=>b.classList.toggle('sel',b.dataset.qbk===k))}
async function bulleOk(){const B=AGB;if(!B)return;const t=$('qb-t').value.trim();if(!t){$('qb-t').focus();toast('Écris un titre');return}
  const jour=$('qb-j').checked,h=jour?'':($('qb-h')||{}).value||B.h,e=jour?'':($('qb-e')||{}).value||B.e;
  if(!jour&&(!h||!e||e<=h)){toast('La fin doit être après le début');return}
  const rep=$('qb-r').value||null;try{localStorage.setItem('qg_aglast',B.k)}catch(_){}
  popClose();await addEvent({d:B.d,h,e,t,k:B.k,rep});selDay=B.d;render();toast(G.on?'Ajouté · aussi dans Google Agenda':'Ajouté')}
const copier=id=>{const s=srcEv(id);if(!s)return;AGCLIP={t:s.t,s:s.s,k:s.k,h:s.h,dur:s.h?Math.max(15,mins(s.e||plus(s.h,30))-mins(s.h)):0};popClose();render();toast(innerWidth<860?`« ${s.t} » copié · choisis le jour puis « Coller »`:`« ${s.t} » copié · clique dans l'agenda puis « Coller ici » (ou ⌘V)`)};
async function coller(d,h){const c=AGCLIP;if(!c)return;popClose();const h2=c.h?(h||c.h):'';await addEvent({d,h:h2,e:h2?plus(h2,c.dur):'',t:c.t,s:c.s,k:c.k});selDay=d;render();toast(`« ${c.t} » collé ${fmtJ(d)}${h2?' à '+h2:''}`)}
async function serieSauf(s,od){s.sauf=[...new Set([...(s.sauf||[]),od])];await upd('agenda',s.id,{sauf:s.sauf});if(s.gcal&&await gTok(true))await gPush(s)}
async function majEv(s,v){await upd('agenda',s.id,{date:v.d,debut:v.h||null,fin:v.e||null});Object.assign(s,v);if(s.gcal&&await gTok(true))await gPush(s);render()}
async function supprimer(s){popClose();const gx=s.gcal?await gDel(s.gcal):'';await del('agenda',s.id);S.agenda=S.agenda.filter(x=>x.id!==s.id);closeSheet();render();toast(gx==='ext'?'Retiré du QG · il reste dans ton Google Agenda':s.rep?'Série supprimée':'Supprimé')}
async function deplacer(s,od,nd,h,e,r){
  if(s.rep){const delta=Math.round((new Date(nd+'T12:00:00')-new Date(od+'T12:00:00'))/DAY);
    choixSerie('Déplacer',async()=>{await serieSauf(s,od);await addEvent({d:nd,h,e,t:s.t,s:s.s,k:s.k});render();toast(`Déplacé ${fmtJ(nd)} seulement`)},async()=>{const x=new Date(s.d+'T12:00:00');x.setDate(x.getDate()+delta);await majEv(s,{d:iso(x),h,e});toast('Toute la série déplacée')},r);return}
  await majEv(s,{d:nd,h,e});toast(`${s.t} : ${fmtJ(nd)} · ${h} → ${e}`)}
async function copierSemaine(){const a=iso(monday(wk)),b=iso(new Date(monday(wk).getTime()+6*DAY));const L=S.agenda.filter(e=>e.d>=a&&e.d<=b&&!e.rep&&!e.auto&&!e.pid);let n=0;
  const sept=x=>{const z=new Date(x+'T12:00:00');z.setDate(z.getDate()+7);return iso(z)};
  for(const e of L){const nd=sept(e.d);if(S.agenda.some(y=>y.d===nd&&y.t===e.t&&(y.h||'')===(e.h||'')))continue;await addEvent({d:nd,h:e.h,e:e.e,t:e.t,s:e.s,k:e.k,df:e.df?sept(e.df):null});n++}
  wk++;render();toast(n?`${n} créneau${n>1?'x':''} copié${n>1?'s':''} sur la semaine du ${fmtS(iso(monday(wk)))}`:'Déjà tout recopié sur la semaine suivante')}
// catégories : nom + couleur, enregistrées dans les réglages (ag_cats)
function catsSheet(){const L=AGCATS;showSheet(`<div class="sh"><div class="avb">●</div><div><h3>Catégories de l'agenda</h3><span class="sub" style="color:var(--muted);font-size:12px">chaque créneau prend la couleur de sa catégorie</span></div>${X}</div>
  <div class="sb"><div class="catl">${L.map((c,i)=>`<div class="catr"><i style="background:${c.c}"></i><input class="inp" data-catn="${i}" value="${esc(c.n)}" aria-label="Nom de la catégorie"><span class="pal">${PAL.map(p=>`<button type="button" class="${p===c.c?'on':''}" data-catc="${i}|${p}" style="background:${p}" aria-label="Couleur ${p}"></button>`).join('')}</span>${c.id==='meet'?'<span class="sub" title="crée un lien Meet et se relie aux fiches prospects">lien Meet</span>':`<button class="ic" data-catdel="${i}" aria-label="Supprimer « ${esc(c.n)} »">${XP}</button>`}</div>`).join('')}</div>
  <button class="btn sm" data-catadd style="margin-top:12px">+ Nouvelle catégorie</button></div>
  <div class="sf"><button class="btn primary" data-catok>Enregistrer</button></div>`)}
const catsLire=()=>document.querySelectorAll('[data-catn]').forEach(x=>{const c=AGCATS[+x.dataset.catn];if(c)c.n=x.value.trim()||c.n});
// formulaire complet (bouton « + Ajouter », « Plus d'options », « Modifier », « Dupliquer »)
function evFields(v,one){return [
  {k:'t',l:'Titre',req:true,ph:'Séance Karim, appel, anniversaire…',v:v.t||''},
  {k:'k',l:'Catégorie',type:'select',opts:CATS().map(c=>({v:c.id,t:c.n})),v:v.k||agLast(v.jour)},
  {k:'d',l:v.rep&&!one?'À partir du':'Date',type:'date',v:v.d},
  {k:'jour',l:'Toute la journée',type:'check',v:!!v.jour,ph:'dans la ligne « Journée » en haut, tu peux caler d\'autres choses en même temps'},
  {k:'df',l:'Jusqu\'au (si ça dure plusieurs jours)',type:'date',v:v.df||''},
  {k:'h',l:'Début',type:'time',v:v.h||'18:00'},
  {k:'e',l:'Fin',type:'time',v:v.e||plus(v.h||'18:00',60)},
  ...(one?[]:[{k:'r',l:'Répéter',type:'select',opts:REPS(v.d),v:v.rep||''},{k:'rf',l:'Jusqu\'à quand (facultatif)',type:'date',v:v.rf||''}]),
  {k:'s',l:'Détail',ph:'facultatif',v:v.s||''}]}
const evVal=g=>{const jour=!!g.jour;return {t:g.t,k:g.k,d:g.d,h:jour?'':g.h,e:jour?'':(g.e&&g.e>g.h?g.e:plus(g.h,60)),df:jour&&g.df&&g.df>g.d?g.df:null,rep:g.r||null,rf:g.r&&g.rf?g.rf:null,s:g.s}};
const agPatch=(x,old)=>{const p={titre:x.t,date:x.d,debut:x.h||null,fin:x.e||null,sous_titre:x.s||null,type:x.k};if(x.df||(old&&old.df))p.date_fin=x.df||null;if(x.rep||(old&&old.rep)){p.repete=x.rep||null;p.repete_fin=x.rf||null}return p};
function agFormSync(){const j=$('g-jour'),r=$('g-r');const sh=(id,on)=>{const x=$(id);if(x)x.closest('.field').style.display=on?'':'none'};
  if(j){sh('g-df',j.checked);['g-h','g-e'].forEach(i=>{const x=$(i);if(x){x.disabled=j.checked;x.closest('.field').classList.toggle('off',j.checked)}})}
  if(r){sh('g-rf',!!r.value);const dd=($('g-d')||{}).value;if(dd){const R=REPS(dd);[...r.options].forEach((o,i)=>{if(R[i])o.text=R[i].t})}}}
document.addEventListener('change',e=>{const id=e.target.id;if(id==='g-jour'||id==='g-r'||id==='g-d')agFormSync();if(id==='g-k')e.target.dataset.touched='1';
  if(id==='g-jour'){const k=$('g-k');if(k&&!k.dataset.touched)k.value=devine(($('g-t')||{}).value)||agLast(e.target.checked)}});
document.addEventListener('input',e=>{if(e.target.id!=='g-t')return;const k=$('g-k');if(!k||k.dataset.touched)return;const g=devine(e.target.value);if(g)k.value=g});
// souris (ordinateur) : cliquer-tirer dans un trou = nouveau créneau de la bonne durée ; glisser un créneau = le déplacer ; tirer son bas = l'allonger
const colAt=(x,y)=>document.elementsFromPoint(x,y).find(el=>el.classList&&el.classList.contains('wcol'));
const minAt=(col,y)=>H0*60+(y-col.getBoundingClientRect().top)/HPX*60;
document.addEventListener('pointerdown',e=>{
  const p=$('agpop'),vide=e.target.classList&&(e.target.classList.contains('wcol')||e.target.classList.contains('wgad'));
  if(p&&p.classList.contains('on')&&!(e.target.closest&&e.target.closest('#agpop'))){popClose();if(vide){agNoClick=Date.now();return}}
  if(e.button!==0||e.pointerType==='touch'||route!=='agenda')return;
  const chip=e.target.closest&&e.target.closest('.wcol button.evc'),col=vide&&e.target.classList.contains('wcol')?e.target:null;
  if(chip){const s=srcEv(chip.dataset.ev);if(!s||!s.h)return;AGD={mode:e.target.classList.contains('rz')?'rz':'mv',el:chip,s,od:chip.dataset.od,x0:e.clientX,y0:e.clientY,m0:mins(s.h),m1:Math.max(mins(s.h)+15,mins(s.e||plus(s.h,30)))}}
  else if(col){AGD={mode:'new',col,x0:e.clientX,y0:e.clientY,m0:minAt(col,e.clientY)};e.preventDefault()}
},true);
document.addEventListener('pointermove',e=>{
  if(!AGD){if(route==='agenda'&&e.pointerType!=='touch'){const c=e.target.closest&&e.target.closest('.wcol');if(c)AGHOV={d:c.dataset.col,m:minAt(c,e.clientY)}}return}
  const dx=e.clientX-AGD.x0,dy=e.clientY-AGD.y0;
  if(!AGD.on){if(Math.abs(dx)<5&&Math.abs(dy)<5)return;AGD.on=true;document.body.classList.add('agdrag')}
  if(AGD.mode==='new'){const m=minAt(AGD.col,e.clientY),a=Math.max(H0*60,Math.floor(Math.min(AGD.m0,m)/15)*15),b=Math.min(H1*60,Math.max(a+15,Math.ceil(Math.max(AGD.m0,m)/15)*15));AGD.a=a;AGD.b=b;
    let g=AGD.col.querySelector('.agghost');if(!g){g=document.createElement('div');g.className='agghost';AGD.col.appendChild(g)}g.style.top=(a-H0*60)/60*HPX+'px';g.style.height=Math.max(12,(b-a)/60*HPX-2)+'px';g.textContent=hhmm(a)+' – '+hhmm(b);return}
  const dm=Math.round(dy/HPX*60/15)*15,el=AGD.el;el.classList.add('drag');
  if(AGD.mode==='rz'){const b=Math.min(H1*60,Math.max(AGD.m0+15,AGD.m1+dm));AGD.a=AGD.m0;AGD.b=b;AGD.nd=AGD.od;el.style.height=Math.max(18,(b-AGD.m0)/60*HPX-2)+'px';el.dataset.lab=hhmm(AGD.m0)+' – '+hhmm(b);return}
  const len=AGD.m1-AGD.m0,a=Math.min(H1*60-len,Math.max(H0*60,AGD.m0+dm)),c=colAt(e.clientX,e.clientY)||AGD.cur||el.parentElement;
  if(c!==el.parentElement){c.appendChild(el);el.style.left='0';el.style.width='calc(100% - 18px)'}
  AGD.cur=c;AGD.a=a;AGD.b=a+len;AGD.nd=c.dataset.col;el.style.top=(a-H0*60)/60*HPX+'px';el.dataset.lab=fmtJ(AGD.nd)+' · '+hhmm(a)+' – '+hhmm(a+len);
});
document.addEventListener('pointerup',async e=>{
  const D=AGD;AGD=null;if(!D)return;document.body.classList.remove('agdrag');
  if(!D.on){if(D.mode==='new'){agNoClick=Date.now();const m=Math.max(H0*60,Math.floor(D.m0/30)*30);bulle(D.col.dataset.col,hhmm(m),hhmm(Math.min(m+60,H1*60)),false,{left:e.clientX,right:e.clientX,top:e.clientY-20})}return}
  agNoClick=Date.now();
  if(D.mode==='new'){const g=D.col.querySelector('.agghost');bulle(D.col.dataset.col,hhmm(D.a),hhmm(D.b),false,g?g.getBoundingClientRect():null);if(g&&!g.isConnected)D.col.appendChild(g);return}
  if(!D.nd||(D.nd===D.od&&D.a===D.m0&&D.b===D.m1)){render();return}
  try{await deplacer(D.s,D.od,D.nd,hhmm(D.a),hhmm(D.b),D.el.getBoundingClientRect())}catch(err){console.error(err);render();toast('Pas réussi à déplacer, réessaie')}
});
// ⌘C / ⌘V (Ctrl sur Windows) : copier le créneau ouvert, le coller là où est la souris
document.addEventListener('keydown',e=>{if(route!=='agenda'||!(e.metaKey||e.ctrlKey)||e.altKey)return;const tg=e.target;if(tg&&(/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)||tg.isContentEditable))return;
  const k=e.key.toLowerCase();if(k==='c'&&AGPOPEV){e.preventDefault();copier(AGPOPEV.id)}
  else if(k==='v'&&AGCLIP){e.preventDefault();if(AGHOV&&innerWidth>=860)coller(AGHOV.d,hhmm(Math.max(H0*60,Math.floor(AGHOV.m/15)*15)));else coller(selDay||TODAY,'')}});
// Sauvegardes (qg-v49) : copie complète de la base chaque nuit (fonction faire_sauvegarde, tâche qg-sauvegarde), 14 gardées
let SAUV=null;
async function sauvLoad(){const r=await T('sauvegardes').select('id,created_at,taille').order('created_at',{ascending:false});SAUV=r.error?{err:true,l:[]}:{l:r.data||[]};if(route==='reglages')render()}
function sauvBlock(){
  if(!SAUV){sauvLoad();return '<section class="block"><div class="bh"><h2 class="t">Sauvegardes</h2></div><p class="empty">Lecture…</p></section>'}
  const L=SAUV.l,d=x=>new Date(x).toLocaleString('fr-FR',{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  return `<section class="block"><div class="bh"><h2 class="t">Sauvegardes</h2><span class="sub">copie complète de ta base chaque nuit · les 14 dernières sont gardées</span><span class="right"><button class="btn sm" data-sauvnow>Sauvegarder maintenant</button></span></div>
    ${SAUV.err?'<p class="empty">Sauvegardes illisibles pour l\'instant.</p>':L.length?`<div class="lines">${L.slice(0,5).map((x,i)=>`<div class="line"><span class="l">${esc(d(x.created_at))}${i?'':' <span class="tag up">la plus récente</span>'}<small>${((+x.taille||0)/1e6).toLocaleString('fr-FR',{maximumFractionDigits:1})} Mo</small></span><span class="r"><button class="btn sm" data-sauvdl="${x.id}">Télécharger</button></span></div>`).join('')}</div>${L.length>5?`<p class="empty" style="margin-top:8px">+ ${L.length-5} plus ancienne${L.length-5>1?'s':''}</p>`:''}`:'<p class="empty">Aucune sauvegarde pour l\'instant.</p>'}
    <p class="empty" style="margin-top:10px">De temps en temps, télécharge la plus récente et range-la sur ton ordi ou ton Drive : si un jour Supabase a un souci, c'est elle qui te sauve. En cas de pépin, demande à Claude de la remettre.</p></section>`;
}
function vReglages(){
  const pl=S.reg.plages||[];
  return sauvBlock()+`<section class="block"><div class="bh"><h2 class="t">Objectif du jour</h2></div>
    <div class="setrow"><span>DM à envoyer par jour<small>+ les relances du jour</small></span><span class="stepper"><button data-dm="-5" aria-label="Moins">−</button><span class="num">${OBJ_DM()}</span><button data-dm="5" aria-label="Plus">+</button></span></div>
    <div class="setrow"><span>Plages proposées dans l'agenda<small>${pl.map(p=>`${esc(p.t)} ${p.h} → ${p.e}`).join(' · ')||'—'} · jamais le dimanche</small></span><span class="quick">${pl.map((p,i)=>`<button class="btn sm" data-plage="${i}">${esc(p.kind)} ${p.h}</button>`).join('')}</span></div>
    <div class="setrow"><span>Objectif d'encaissement du mois</span><span class="stepper"><button data-obj="-250" aria-label="Moins">−</button><span class="num">${eur(OBJ())}</span><button data-obj="250" aria-label="Plus">+</button></span></div></section>
  <section class="block"><div class="bh"><h2 class="t">Offres et prix</h2><span class="sub">prix en une fois, jamais de mensualité</span><span class="right"><button class="btn sm" data-addoffre>+ Offre</button></span></div>
    <div class="lines">${S.offres.map(o=>`<div class="line"><span class="l">${esc(o.nom)}<small>${o.jours} jours · ${o.lien_stripe?'<span style="color:var(--green)">lien Stripe ✓</span>':o.lien_test?'<span style="color:var(--amber)">ancien lien de test : à recréer en vrai</span>':'pas encore de lien Stripe'}</small></span><span class="r quick"><span class="num" style="color:var(--fg)">${eur(o.prix)}</span>${o.lien_stripe?'':`<button class="btn sm primary" data-mklien="${o.id}">Créer le lien Stripe</button>`}<button class="btn sm" data-editoffre="${o.id}">Modifier</button><button class="btn sm" data-deloffre="${o.id}" aria-label="Supprimer">✕</button></span></div>`).join('')||'<p class="empty">Aucune offre.</p>'}</div></section>
  <section class="block"><div class="bh"><h2 class="t">Services dans l'offre</h2><span class="right"><button class="btn sm" data-addsvc>+ Service</button></span></div>
    <div class="lines">${SERVICES().map((s,i)=>`<div class="line"><span class="l">${esc(s)}</span><span class="r"><button class="btn sm" data-delsvc="${i}" aria-label="Supprimer">✕</button></span></div>`).join('')}</div></section>
  <section class="block"><div class="bh"><h2 class="t">Transfos</h2><span class="sub">montrées en visio, jamais envoyées</span><span class="right"><button class="btn sm" data-addtr>+ Transfo</button></span></div><div id="trlist"><p class="empty">Chargement…</p></div></section>
  <section class="block"><div class="bh"><h2 class="t">Messages types</h2><span class="sub">{prénom} et {vidéo} se remplissent tout seuls</span><span class="right"><button class="btn sm" data-addscript>+ Message</button></span></div>
    <div class="lines">${S.scripts.map(s=>`<div class="line"><span class="l">${esc(s.titre)}<small style="white-space:normal">${esc(s.texte)}</small></span><span class="r quick"><button class="btn sm" data-editscript="${s.id}">Modifier</button><button class="btn sm" data-delscript="${s.id}" aria-label="Supprimer">✕</button></span></div>`).join('')}</div></section>
  <section class="block"><div class="bh"><h2 class="t">Contrat</h2></div>
    <div class="setrow"><span>Ton nom sur le contrat<small>${esc(S.reg.coach_nom||'pas encore indiqué')}</small></span><span><button class="btn sm" data-coachnom>Modifier</button></span></div>
    <div class="setrow"><span>Texte du contrat<small>${S.reg.contrat_modele?'ton texte':'modèle proposé, à relire avant le 1er envoi'}</small></span><span><button class="btn sm ${S.reg.contrat_modele?'':'primary'}" data-contratmod>${S.reg.contrat_modele?'Modifier':'Relire'}</button></span></div></section>
  <section class="block"><div class="bh"><h2 class="t">Comptes reliés</h2></div>
    <div class="lines"><div class="line"><span class="l">Supabase<small>ta base de données</small></span><span class="r"><span class="tag up">Relié</span></span></div><div class="line"><span class="l">Google Agenda + Meet<small>${!G.cid?'ID client Google à ajouter dans config.js':G.on?'R1, R2 et séances envoyés dans ton agenda avec un lien Meet':'tes appels créent un événement Google avec lien Meet'}</small></span><span class="r quick">${!G.cid?'<span class="tag neutral">À configurer</span>':G.on?'<span class="tag up">Relié</span><button class="btn sm" data-gout>Déconnecter</button>':'<button class="btn sm primary" data-gconnect>Connecter Google Agenda</button>'}</span></div><div class="line"><span class="l">Stripe<small>${stripeEtat()} · ${S.offres.filter(o=>o.lien_stripe).length} offre${S.offres.filter(o=>o.lien_stripe).length>1?'s':''} sur ${S.offres.length} avec un lien</small></span><span class="r">${STRIPE.ok===null?`<span class="tag neutral">${STRIPE.err?'Non vérifié':'Vérification…'}</span>`:STRIPE.ok?`<span class="tag up">Relié${STRIPE.test?' · mode test':''}</span>`:'<span class="tag bad">Clé manquante</span>'}</span></div><div class="line"><span class="l">Paiement reçu automatiquement<small>Stripe prévient QG : prospect signé, athlète créé, notification</small></span><span class="r quick">${stripeAutoOk()?`<span class="tag up">Branché${S.reg.stripe_whsec.mode==='test'?' · mode test':''}</span>`:STRIPE.ok?'<button class="btn sm primary" data-stripeauto>Brancher</button>':'<span class="tag neutral">après la clé Stripe</span>'}</span></div><div class="line"><span class="l">Assistant de réponse (Claude)<small>${AI.ok?'analyse tes captures de conversation · environ 5 centimes par analyse':'clé Anthropic à coller dans Supabase → Edge Functions → Secrets (ANTHROPIC_API_KEY)'}</small></span><span class="r">${AI.ok===null?`<span class="tag neutral">${AI.err?'Non vérifié':'Vérification…'}</span>`:AI.ok?'<span class="tag up">Relié</span>':'<span class="tag bad">Clé manquante</span>'}</span></div><div class="line"><span class="l">Notifications sur cet appareil<small>résumé du matin, « X a payé »</small></span><span class="r quick">${NOTIF.etat==='on'?'<span class="tag up">Activées</span><button class="btn sm" data-notiftest>Tester</button>':NOTIF.etat==='non'?'<span class="tag neutral">Pas possible ici</span>':'<button class="btn sm primary" data-notifon>Activer</button>'}</span></div><div class="line"><span class="l">LEGACY OS<small>dernière séance de chaque athlète · ${esc(osEtat())}</small></span><span class="r quick">${osTag()}</span></div></div>
    <p class="empty" style="margin-top:12px">Connecté en tant que ${esc(S.user||'')}. <button class="btn sm" data-logout>Se déconnecter</button></p>
    <div class="setrow"><span>Mot de passe<small>pour te connecter sans attendre un email (2 emails par heure maximum)</small></span><span><button class="btn sm" data-setpass>Définir un mot de passe</button></span></div></section>`;
}

function render(){
  if(G.on){if(route==='agenda'&&agMode==='mois'){const m1=new Date(T0.getFullYear(),T0.getMonth()+mo,1),m=new Date(m1);m.setDate(1-((m1.getDay()+6)%7));for(let i=0;i<6;i++){const x=new Date(m);x.setDate(m.getDate()+i*7);x.setHours(0,0,0,0);gLoad(x)}}else gLoad(monday(route==='agenda'?wk:0));if(gValid())gProches()}
  if(route==='reglages')stripePing();
  if(route==='reglages'||route==='prospection')aiPing();
  $('nav').innerHTML=nav(false); $('tabbar').innerHTML=nav(true);
  $('topbar').innerHTML=topbar(TITLES[route]);
  $('footpct').textContent=Math.min(100,Math.round(encMois()/OBJ()*100))+' %';
  $('view').innerHTML=({dashboard:vDash,prospection:vProsp,reels:vReels,crm:vCRM,videos:vVideos,athletes:vAth,ventes:vVentes,agenda:vAgenda,reglages:vReglages})[route]();
  if(route==='reglages')trLoad().then(trListe).catch(()=>{const b=$('trlist');if(b)b.innerHTML='<p class="empty">Transfos illisibles.</p>'});
}

// ---------- fiche / panneaux ----------
const sheet=$('sheet'),scrim=$('scrim');
function showSheet(h){sheet.innerHTML=h;sheet.classList.add('on');scrim.classList.add('on');sheet.setAttribute('aria-hidden','false')}
function closeSheet(){sheet.querySelectorAll('iframe,video').forEach(f=>{try{f.pause&&f.pause()}catch(_){}f.remove()});sheet.classList.remove('on');scrim.classList.remove('on');sheet.setAttribute('aria-hidden','true');sheetId=null}
const X='<button class="ic" data-close aria-label="Fermer" style="margin-left:auto"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
let tt;function toast(m){const t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('on'),2400)}
function flash(p){const f=$('flash');$('flashname').textContent=p.prenom;$('flashsub').textContent=`${p.offre||''} · ${eur(p.montant)}`;f.classList.add('on');f.setAttribute('aria-hidden','false');setTimeout(()=>{f.classList.remove('on');f.setAttribute('aria-hidden','true')},reduced?600:1700)}
const P=()=>S.prospects.find(x=>x.id===sheetId);
async function addNote(p,t){const n=await ins('notes',{prospect_id:p.id,texte:t});(S.notes[p.id]=S.notes[p.id]||[]).unshift({d:n.created_at.slice(0,10),t,id:n.id})}

function openSheet(pid){
  const p=S.prospects.find(x=>x.id===pid);if(!p)return;sheetId=p.id;
  const i=ETAPES.findIndex(e=>e.k===p.etape),ouvert=!FERME.includes(p.etape),enSuivi=p.etape==='suivi';
  const si=p.video_slug&&p.etape==='nouveau'?2:p.etape==='nouveau'?0:['contacte','r1p'].includes(p.etape)?3:5;
  const scr=S.scripts[si]||S.scripts[0]||{titre:'message',texte:'Salut {prénom} !'};
  const msg=fill(scr.texte,p);
  const SL=slots();
  showSheet(`
  <div class="sh"><div class="avb">${ini(p.prenom)}</div><div style="min-width:0"><h3>${esc(p.prenom)}</h3><span class="pills">${srcPill(p)}${stPill(p.etape)}${tempTag(p)}${ouvert&&i>0&&FLUX.includes(p.etape)?`<button class="back" data-back title="Revenir à « ${esc(ETAPES[i-1].t)} »">← revenir à « ${esc(ETAPES[i-1].t.split(' · ')[0])} »</button>`:''}</span></div>${X}</div>
  <div class="sb">
    <div class="g"><div class="quick">${p.tel?`<a class="btn sm" href="${wa(p.tel,msg)}" target="_blank" rel="noopener">${ICON.wa} WhatsApp</a>`:''}${p.insta?`<a class="btn sm" href="${igUrl(p.insta)}" target="_blank" rel="noopener">${ICON.ig} Instagram</a>`:''}<button class="btn sm" data-copy="${esc(msg)}">Copier « ${esc(scr.titre)} »</button><button class="btn sm" data-asfor="${p.id}">Assistant de réponse</button><button class="btn sm" data-edit>Modifier la fiche</button></div></div>
    ${ouvert?`<div class="g"><div class="nextact"><div class="a"><span>${esc(p.action||NEXT[p.etape]||'')}</span><span class="tag ${p.next_date&&diff(p.next_date)<0?'bad':p.next_date&&diff(p.next_date)===0?'warn':'neutral'}">${p.next_date?rel(p.next_date):'—'}</span></div><div class="acts"><button class="btn sm" data-done>Fait</button><button class="btn sm" data-push="2">+2 j</button><button class="btn sm" data-push="7">+1 sem.</button><button class="btn sm" data-chg>Changer…</button>${CALE.includes(p.etape)?`<button class="btn sm" data-slots>Caler le ${quelR(p).toUpperCase()}</button>`:''}${aConf(p)?`<button class="btn sm" data-slots>Reprogrammer</button>`:''}</div><div class="slots" id="slots" hidden><div id="slots-g" style="display:contents">${slotsG(p)}</div>${SL.map((s,k)=>`<button class="btn sm" data-meet="${s.d}|${s.h}">${fmtJ(s.d)} · ${s.h}</button>`).join('')}<button class="btn sm" data-meetcustom>Autre créneau…</button></div></div></div>`:''}
    ${enSuivi?`<div class="g"><div class="nextact suivi"><div class="a"><span>${esc(p.action||'Prendre des nouvelles')}</span><span class="tag ${p.next_date&&diff(p.next_date)<=0?'warn':'neutral'}">${p.next_date?fmtL(p.next_date)+' · '+rel(p.next_date):'—'}</span></div>${situation(p)?`<p class="sit">${esc(situation(p))}</p>`:''}<div class="acts"><button class="btn sm" data-push="14">+2 sem.</button><button class="btn sm" data-push="30">+1 mois</button><button class="btn sm" data-suivi>Modifier…</button></div></div></div>`:''}
    <div class="g"><h4>Chances de signer</h4><div class="slider"><input type="range" id="ch-${p.id}" min="5" max="95" step="5" value="${chance(p)}" data-chance ${ouvert?'':'disabled'}><span id="chv-${p.id}">${chanceHTML(chance(p))}</span></div></div>
    <div class="g"><h4>Contact</h4><dl class="kv"><dt>Instagram</dt><dd>${p.insta?'@'+esc(p.insta):'<span style="color:var(--dim)">—</span>'}</dd><dt>Téléphone</dt><dd>${p.tel?`<code>${esc(p.tel)}</code> <button class="btn sm" data-copy="${esc(p.tel)}" style="margin-left:6px">Copier</button>`:'<span style="color:var(--dim)">—</span>'}</dd><dt>Email</dt><dd>${esc(p.email||'—')}</dd><dt>Objectif</dt><dd>${esc(p.objectif||'—')}</dd><dt>Source</dt><dd>${SRC[p.source]?SRC[p.source].t:'—'}${p.video_slug?' · « '+esc(videoT(p.video_slug))+' »':''}</dd>${(()=>{const x=igDe(p);if(!x)return '';const v=provOf(x);return `<dt>Trouvé via</dt><dd>${esc(v.src||'Prospection Insta')}${x.fait_le?' · contacté le '+fmtS(x.fait_le):''}${v.quote?`<small style="display:block;color:var(--muted)">« ${esc(v.quote.slice(0,140))} »</small>`:''}</dd>`})()}</dl></div>
    <div class="g"><h4>Offre · du R1 au R2</h4><dl class="kv"><dt>Formule</dt><dd><select id="of-${p.id}" class="inp" data-offre><option value="" ${!p.offre?'selected':''}>À définir</option>${S.offres.map(o=>`<option value="${o.id}" ${o.nom===p.offre?'selected':''}>${esc(o.nom)} · ${eur(o.prix)}</option>`).join('')}</select></dd>
      <dt>Lead magnet</dt><dd>${p.lm_envoye||p.source==='prepa'?`<span class="quick"><span class="tag up">Envoyé${p.lm_envoye?' · '+fmtS(p.lm_envoye):''}</span>${p.lm_envoye?'<button class="btn sm" data-unlm title="Annuler">Annuler</button>':''}</span>`:ouvert?'<button class="btn sm" data-lm>Marquer envoyé</button>':'<span style="color:var(--dim)">—</span>'}</dd>
      ${[...R1R2,'gagne'].includes(p.etape)||p.vid_envoyee?`<dt>Vidéo d'offre</dt><dd>${p.vid_envoyee?`<span class="quick"><span class="tag up">Envoyée${p.vid_vue?' · regardée':''}</span><button class="btn sm" data-unvid title="Annuler">Annuler</button></span>`:ouvert?`<button class="btn sm" data-vid>Marquer envoyée</button>`:'<span style="color:var(--dim)">—</span>'}</dd>
      `:''}
      <dt>Offre perso</dt><dd>${p.offre_prete?`<span class="quick"><span class="tag up">Prête · ${eur(p.montant)}</span><button class="btn sm" data-present>Présenter en visio</button><button class="btn sm" data-prep>Modifier</button></span>`:ouvert?`<button class="btn sm" data-prep>Préparer l'offre</button>`:'<span style="color:var(--dim)">—</span>'}</dd>
      <dt>Récap + contrat</dt><dd>${recapCell(p)}</dd>
      ${ouvert?`<dt>Paiement</dt><dd><span class="quick">${offreOf(p).lien_stripe||STRIPE.ok!==false?'<button class="btn sm" data-paylink>Envoyer le lien de paiement</button>':'<a class="btn sm" href="#reglages">Brancher Stripe</a>'}<button class="btn sm" data-paysur>Lien sur mesure</button><button class="btn sm" data-paid>Paiement reçu</button></span></dd>`:''}
      ${nextMeet(p)?`<dt>Lien Meet</dt><dd><span class="quick"><a class="btn sm" href="${esc(nextMeet(p).meet)}" target="_blank" rel="noopener">Ouvrir</a>${p.tel?`<a class="btn sm" href="${wa(p.tel,`${prenom(p.prenom)}, voici le lien pour notre appel ${fmtJ(nextMeet(p).d)} à ${nextMeet(p).h} : ${nextMeet(p).meet}`)}" target="_blank" rel="noopener">${ICON.wa} Envoyer</a>`:''}<button class="btn sm" data-copy="${esc(nextMeet(p).meet)}">Copier</button></span></dd>`:''}</dl></div>
    <div class="g"><h4>Historique</h4><div style="display:flex;gap:6px;margin-bottom:12px"><input class="inp" id="note-${p.id}" placeholder="Note : appel, DM, objection…"><button class="btn sm" data-note>Ajouter</button></div><div class="tl">${notesOf(p).map(n=>`<div><small>${fmtS(n.d)}</small><span>${esc(n.t)}</span></div>`).join('')||'<p class="empty">Aucune note.</p>'}</div></div>
    <div class="g"><button class="btn sm" data-delprospect style="color:var(--dim)">Supprimer ce prospect</button></div>
  </div>
  <div class="sf">${ouvert?piedFiche(p):enSuivi?`<button class="btn primary" data-reprise>Reprendre le contact</button><button class="btn" data-perdu>Perdu</button>`:`${p.etape==='perdu'?'<button class="btn" data-suivi>À recontacter…</button>':''}<button class="btn" data-move="nouveau">Rouvrir</button>`}</div>`);
}
function formSheet(title,fields,submitLabel,onSubmit,extraTop){
  sheetId=null;
  showSheet(`<div class="sh"><div class="avb">+</div><div><h3>${esc(title)}</h3>${extraTop||''}</div>${X}</div>
  <form class="sb form" id="gform">${fields.map(f=>`<div class="field"><label for="g-${f.k}">${esc(f.l)}</label>${f.type==='select'?`<select class="inp" id="g-${f.k}">${f.opts.map(o=>`<option value="${esc(o.v)}" ${o.v===f.v?'selected':''}>${esc(o.t)}</option>`).join('')}</select>`:f.type==='textarea'?`<textarea class="inp" id="g-${f.k}" rows="3" placeholder="${esc(f.ph||'')}">${esc(f.v||'')}</textarea>`:f.type==='check'?`<label class="chk"><input type="checkbox" id="g-${f.k}" ${f.v?'checked':''}><span>${esc(f.ph||'')}</span></label>`:`<input class="inp" id="g-${f.k}" type="${f.type||'text'}" ${f.req?'required':''} placeholder="${esc(f.ph||'')}" value="${esc(f.v||'')}" ${f.type==='tel'?'inputmode="tel"':''}${f.list?` list="dl-${f.k}"`:''}>${f.list?`<datalist id="dl-${f.k}">${f.list.map(o=>`<option value="${esc(o)}"></option>`).join('')}</datalist>`:''}`}</div>`).join('')}</form>
  <div class="sf"><button class="btn primary" form="gform" type="submit">${esc(submitLabel)}</button></div>`);
  $('gform').addEventListener('submit',async e=>{e.preventDefault();const g={};fields.forEach(f=>{const el=$('g-'+f.k);g[f.k]=el.type==='checkbox'?(el.checked?'1':''):el.value.trim()});try{await onSubmit(g)}catch(err){console.error(err)}});
  sheet.querySelectorAll('#gform input[type=checkbox]').forEach(c=>c.dispatchEvent(new Event('change',{bubbles:true})));
  const first=sheet.querySelector('input,select,textarea');first&&first.focus();
}
// « Toute la journée » coché : début et fin grisés

// « Reçu » (qg-v62) : le montant est déjà rempli ; s'il est plus petit que prévu, la date du reste apparaît
const finMois=()=>{const z=new Date(T0.getFullYear(),T0.getMonth()+1,0),f=iso(z);return diff(f)>=3?f:iso(d(14))};
function openRecu(id,mo){
  const a=S.athletes.find(x=>x.id===id),x=mensuelDe(a);if(!x)return;
  const du=resteMois(x,mo),deja=recuPart(x,mo),n=x.plan?moisEcart(x.d0,mo)+1:0;
  formSheet('Reçu de '+prenom(a.prenom)+' · '+(n?`paiement ${n}/${x.plan.length}`:nomMois(mo)),[
    {k:'m',l:'Montant reçu (€)',v:String(du),type:'number'},
    {k:'le',l:x.plan?'Le reste, il le paie quand ?':'Le reste, il le paie quand ? (vide = le mois est réglé)',type:'date',v:x.plan?finMois():''},
  ],'Enregistrer',async g=>{
    const v=Math.round(+String(g.m).replace(',','.')*100)/100;
    if(!(v>0))return toast('Mets un montant');
    if(x.plan&&v>du)return toast(`Il reste ${eur(du)} sur ce paiement, pas plus`);
    const moins=v<du,le=moins?g.le:'';
    if(moins&&x.plan&&!le)return toast('Mets la date du reste');
    if(le&&le<TODAY)return toast('La date du reste est déjà passée');
    const b=sheet.querySelector('.sf .btn');if(b.disabled)return;b.disabled=true;
    try{await encaisser(a,mo,v,le)}catch(err){b.disabled=false;throw err}
  },deja?`<small style="color:var(--muted)">${eur(deja)} déjà reçus sur ${eur(montantMois(x,mo))}</small>`:'');
  const m=$('g-m'),f=$('g-le').closest('.field');m.step='any';m.min='0';$('g-le').min=TODAY;
  const info=document.createElement('p');info.className='recu-info';m.closest('.field').append(info);
  const maj=()=>{const v=Math.round(+String(m.value).replace(',','.')*100)/100,moins=v>0&&v<du;f.style.display=moins?'':'none';info.textContent=moins?`Il restera ${eur(Math.round((du-v)*100)/100)} à payer.`:''};
  m.addEventListener('input',maj);maj();m.select();
}
// le = date promise pour le reste (vide = mois réglé)
async function encaisser(a,mo,v,le){
  const x=mensuels()[a.id],n=x.plan?moisEcart(x.d0,mo)+1:0,ac=le?' · acompte':'';
  const w=await ins('ventes',{date:TODAY,prenom:a.prenom,offre:n?`Paiement ${n}/${x.plan.length}${ac} · ${a.offre||'Coaching'}`:'Mensualité · '+nomMois(mo)+ac,montant:v,mode:x.mode||'virement',facture:false,prospect_id:a.prospect_id||null});S.ventes.unshift(w);
  const nx=le?{...x,part:{...(x.part||{}),[mo]:{r:Math.round((recuPart(x,mo)+v)*100)/100,le}}}:{...x,paye:[...new Set([...(x.paye||[]),mo])].slice(-24)};
  await setReg('mensuels',{...mensuels(),[a.id]:nx});closeSheet();render();
  toast(prenom(a.prenom)+' · '+eur(v)+' reçu'+(le?` · reste ${eur(resteMois(nx,mo))} le ${fmtS(le)}`:x.plan?(planReste(nx)>0?' · reste '+eur(planReste(nx)):' · tout est payé'):''));
}
// un paiement supprimé : son mois redevient à payer (en gardant ce qui reste reçu s'il a été payé en plusieurs morceaux)
async function annulerRecu(v){
  const a=S.athletes.find(x=>x.prenom===v.prenom),x=a&&mensuels()[a.id];if(!x)return;
  const pe=/^Paiement (\d+)\//.exec(v.offre||''),me=/^Mensualité · (\S+)/.exec(v.offre||'');let mo=null;
  if(pe&&x.plan)mo=moisPlus(x.d0,+pe[1]-1);
  else if(me&&!x.plan){const m0=v.date.slice(0,7);for(let k=0;k<12&&!mo;k++)if(nomMois(moisPlus(m0,-k))===me[1])mo=moisPlus(m0,-k)}
  if(!mo||!(moisPaye(x,mo)||partDe(x,mo)))return;
  const nx={...x,paye:(x.paye||[]).filter(y=>y!==mo)},p=partDe(x,mo);
  if(p){const reste=Math.round(((moisPaye(x,mo)?montantMois(x,mo):+p.r||0)-v.montant)*100)/100,pt={...x.part};if(reste>0)pt[mo]={...p,r:reste};else delete pt[mo];nx.part=pt}
  await setReg('mensuels',{...mensuels(),[a.id]:nx});
}

function openAdd(pre){
  formSheet('Nouveau prospect',[
    {k:'prenom',l:'Prénom et nom',req:true,ph:'Samy Khelifi',v:pre?.prenom||''},
    {k:'insta',l:'Instagram (sans @)',ph:'samy.lift',v:pre?.insta||''},
    {k:'tel',l:'Téléphone',type:'tel',ph:'06 …',v:pre?.tel||''},
    {k:'source',l:'Source',type:'select',opts:Object.keys(SRC).map(k=>({v:k,t:SRC[k].t})),v:pre?.source||'ig'},
    {k:'objectif',l:'Objectif',ph:'1re compète de street lifting'},
    {k:'offre',l:'Offre visée',type:'select',v:'',opts:[{v:'',t:'À définir (après le R1)'}].concat(S.offres.map(o=>({v:o.id,t:o.nom+' · '+eur(o.prix)})))},
    {k:'note',l:'Première note',type:'textarea',ph:"Ce qu'il a dit, d'où il vient…"},
  ],'Ajouter au CRM',async g=>{
    const o=S.offres.find(x=>x.id===g.offre);/* pas d'offre choisie = « à définir » (le montant reste une estimation interne) */
    const p=await ins('prospects',{prenom:g.prenom,insta:g.insta.replace('@',''),tel:g.tel,source:g.source,video_slug:pre?.video_slug||null,objectif:g.objectif,etape:'nouveau',montant:o?o.prix:(S.offres[0]?.prix||700),offre:o?o.nom:null,chance:BASE.nouveau,action:NEXT.nouveau,next_date:TODAY});
    S.prospects.unshift(p);S.notes[p.id]=[];await addNote(p,g.note||'Ajouté au CRM.');
    if(pre?.igId){const x=S.ig.find(y=>y.id===pre.igId);if(x)await upd('ig_comptes',x.id,{prospect_id:p.id},x)}
    closeSheet();filtre='all';if(location.hash!=='#crm')location.hash='crm';else render();toast("Prospect ajouté · premier message aujourd'hui")});
}
function openEdit(p){
  formSheet('Modifier la fiche',[
    {k:'prenom',l:'Prénom et nom',req:true,v:p.prenom},{k:'insta',l:'Instagram (sans @)',v:p.insta||''},{k:'tel',l:'Téléphone',type:'tel',v:p.tel||''},{k:'email',l:'Email',type:'email',v:p.email||''},
    {k:'source',l:'Source',type:'select',opts:Object.keys(SRC).map(k=>({v:k,t:SRC[k].t})),v:p.source},{k:'objectif',l:'Objectif',v:p.objectif||''},
  ],'Enregistrer',async g=>{await upd('prospects',p.id,{prenom:g.prenom,insta:g.insta.replace('@',''),tel:g.tel,email:g.email,source:g.source,objectif:g.objectif},p);render();openSheet(p.id);toast('Fiche enregistrée')});
}
const RAISONS=['Prix','Pas le moment','Ne répond plus','Pas sérieux','Autre'];
function openPerdu(p){
  showSheet(`<div class="sh"><div class="avb">${ini(p.prenom)}</div><div><h3>${esc(prenom(p.prenom))} : perdu</h3><span class="sub" style="color:var(--muted);font-size:12px">écris pourquoi, en quelques mots</span></div>${X}</div>
  <form class="sb form" id="pdform"><div class="field"><label for="pd-r">Pourquoi</label><div class="quick" style="margin-bottom:8px">${['Déjà coaché','Pas intéressé par un coaching','Argent','Pas le moment','Ne répond plus','Pas la cible'].map(r=>`<button type="button" class="btn sm" data-pdr="${esc(r)}">${esc(r)}</button>`).join('')}</div><textarea class="inp" id="pd-r" rows="3" required placeholder="Touche une raison ou écris-la : déjà coaché par un pote, ne veut pas payer…"></textarea></div></form>
  <div class="sf"><button class="btn" type="button" data-open="${p.id}">Annuler</button><button class="btn primary" form="pdform" type="submit">Classer perdu</button></div>`);
  $('pdform').addEventListener('submit',async e=>{e.preventDefault();const r=$('pd-r').value.trim();if(r)await moveTo(p,'perdu',null,r)});
  sheet.querySelectorAll('[data-pdr]').forEach(b=>b.addEventListener('click',()=>{const r=$('pd-r');r.value=r.value.trim()?b.dataset.pdr+' · '+r.value.trim():b.dataset.pdr;r.focus()}));
  $('pd-r').focus();
}
// Follow-up : la situation du prospect + dans combien de temps on reprend des nouvelles
function openSuivi(p){
  const deja=p.etape==='suivi';
  const DELAIS=[['2 sem.',14],['1 mois',30],['2 mois',61],['3 mois',91],['6 mois',182]].map(([t,n])=>[t,iso(d(n))]);
  const defDate=deja&&p.next_date?p.next_date:iso(d(30));
  const ACTS=['Prendre des nouvelles : a-t-il progressé ?','Reproposer un appel','Caler le R2','Lui envoyer une vidéo utile'];
  const defAct=deja?(p.action||ACTS[0]):ACTS[0];
  sheetId=null;
  showSheet(`<div class="sh"><div class="avb">${ini(p.prenom)}</div><div><h3>À recontacter · ${esc(prenom(p.prenom))}</h3><small style="color:var(--muted)">la date et pourquoi : il remonte tout seul le jour venu</small></div>${X}</div>
  <form class="sb form" id="sform">
    <div class="field"><label for="s-sit">Pourquoi</label><textarea class="inp" id="s-sit" rows="3" placeholder="Pas d'argent pour l'instant, il en aura en janvier.">${esc(deja?situation(p):'')}</textarea></div>
    <div class="field"><label for="s-date">Le recontacter</label><input class="inp" id="s-date" type="date" value="${defDate}"><div class="quick fchips">${DELAIS.map(([t,v])=>`<button type="button" class="btn sm ${v===defDate?'on':''}" data-sdate="${v}">${t} <small style="color:var(--muted)">${fmtS(v)}</small></button>`).join('')}</div></div>
  </form>
  <div class="sf"><button class="btn" type="button" data-sback>Retour</button><button class="btn primary" form="sform" type="submit">${deja?'Enregistrer':'Mettre de côté'}</button></div>`);
  sheet.querySelectorAll('[data-sdate]').forEach(b=>b.onclick=()=>{$('s-date').value=b.dataset.sdate;sheet.querySelectorAll('[data-sdate]').forEach(x=>x.classList.toggle('on',x===b))});
  $('s-date').addEventListener('input',()=>sheet.querySelectorAll('[data-sdate]').forEach(x=>x.classList.toggle('on',x.dataset.sdate===$('s-date').value)));
  sheet.querySelector('[data-sback]').onclick=()=>openSheet(p.id);
  $('sform').addEventListener('submit',async e=>{e.preventDefault();
    const sit=$('s-sit').value.trim(),dd=$('s-date').value||iso(d(30)),act=sit?('Recontacter · '+sit).slice(0,90):ACTS[0];
    const from=p.etape;
    try{
      await upd('prospects',p.id,{etape:'suivi',chance:BASE.suivi,action:act,next_date:dd},p);
      if(!deja)await addNote(p,`« ${etapeT(from)} » → « À recontacter »`);
      await addNote(p,`Follow-up : ${sit||'—'} · à recontacter le ${fmtL(dd)}.`);
    }catch(err){console.error(err);toast('Pas enregistré, réessaie');return}
    render();openSheet(p.id);toast(`${prenom(p.prenom)} à recontacter ${rel(dd)}`);
  });
  $('s-sit').focus();
}
// fin du follow-up : on reprend la conversation (retour en « Contacté », relance aujourd'hui)
async function reprise(p){
  // on reprend là où il en était avant d'être mis de côté (dernière note « X » → « À recontacter / Follow-up »)
  let k=p.lm_envoye||p.source==='prepa'?'contacte':'nouveau';
  for(const n of notesOf(p)){const m=n.t.match(/^« ([^»]+) » → « (?:Follow-up|À recontacter) »/);if(m&&LAB2K[m[1]]&&FLUX.includes(LAB2K[m[1]])){k=LAB2K[m[1]];break}}
  if(['r1','r2c'].includes(k))k=k==='r1'?'r1p':'r2p';   // l'ancien rendez-vous est passé : on en repropose un
  await upd('prospects',p.id,{etape:k,chance:BASE[k],action:p.action||'Prendre des nouvelles',next_date:TODAY},p);
  await addNote(p,`« À recontacter » → « ${etapeT(k)} » : on reprend le contact.`);
  toast(`${prenom(p.prenom)} → ${etapeT(k)} · relance aujourd'hui`);render();openSheet(p.id);
}
function openSigne(p){
  const tot=+p.montant||0,jour=Math.min(28,+TODAY.slice(8));
  formSheet('Signé · '+prenom(p.prenom),[
    {k:'n',l:'Il paie en',type:'select',v:'1',opts:[1,2,3,4,5,6].map(n=>({v:String(n),t:n===1?'une fois':n+' fois'}))},
    {k:'pl',l:'Montant de chaque paiement (€)',v:String(tot),req:true},
    {k:'j',l:'Jour du paiement chaque mois',type:'number',v:String(jour)},
    {k:'mode',l:'Comment il paie',type:'select',v:'virement',opts:[['virement','Virement'],['lydia','Lydia'],['especes','Espèces'],['carte','Carte']].map(([v,t])=>({v,t}))},
    {k:'recu',l:'Le 1er paiement est déjà sur ton compte ?',type:'select',v:'oui',opts:[{v:'oui',t:'Oui, reçu'},{v:'non',t:'Pas encore, il arrive'}]}
  ],'Signé',async g=>{
    const n=+g.n||1,pl=lireMontants(g.pl);
    if(pl.length!==n){toast(n===1?'Écris le montant payé':`Écris ${n} montants séparés par des virgules`);return}
    await moveTo(p,'gagne',g.mode,null,{plan:pl,j:Math.min(28,Math.max(1,+g.j||jour)),recu:g.recu==='oui'});
  },`<p class="sub" style="margin:2px 0 0">${eur(tot)} au total · Stripe : bouton « Paiement reçu »</p>`);
  const sel=$('g-n'),pl=$('g-pl'),fj=$('g-j').closest('.field');
  const maj=()=>{const n=+sel.value;pl.value=decoupe(tot,n).join(', ');fj.hidden=n<2;$('g-recu').previousElementSibling.textContent=n<2?'Le paiement est déjà sur ton compte ?':'Le 1er paiement est déjà sur ton compte ?'};
  sel.addEventListener('change',maj);maj();
}
async function moveTo(p,k,mode,raison,pay){
  const from=p.etape;
  const patch={etape:k,chance:BASE[k]};
  if(k==='gagne'){patch.next_date=null;patch.action='';patch.paye=true;patch.contrat_signe=true}
  else if(k==='perdu'){patch.next_date=null;patch.action=raison||''}
  else if(k==='r1f'||k==='r2'){patch.action=NEXT[k];patch.next_date=k==='r1f'?TODAY:iso(d(2))}
  else{patch.action=NEXT[k];patch.next_date=p.next_date&&diff(p.next_date)>=0?p.next_date:iso(d(k==='r1'?1:2))}
  await upd('prospects',p.id,patch,p);await addNote(p,`« ${etapeT(from)} » → « ${etapeT(k)} »${raison?' · raison : '+raison:''}`);
  if(k==='gagne'){
    const plan=pay&&(pay.plan.length>1||!pay.recu)?pay:null,tot=pay?pay.plan.reduce((s,v)=>s+v,0):p.montant;
    if(pay&&tot!==p.montant)await upd('prospects',p.id,{montant:tot},p);
    if(pay&&!pay.recu&&pay.plan.length<2)await upd('prospects',p.id,{paye:false},p);
    const o=S.offres.find(x=>x.nom===p.offre)||S.offres.find(x=>x.prix===p.montant)||{nom:p.offre||'Coaching',prix:p.montant,jours:91};
    if(!plan){const v=await ins('ventes',{date:TODAY,prenom:p.prenom,offre:o.nom,montant:p.montant,mode:mode||'virement',facture:false,prospect_id:p.id});S.ventes.unshift(v)}
    const a=await ins('athletes',{prenom:p.prenom,offre:o.nom,prix:p.montant,debut:TODAY,fin:iso(d(o.jours||91)),derniere_seance:null,prospect_id:p.id});S.athletes.push(a);
    if(plan){const n=plan.plan.length,x={m:plan.plan[0],j:plan.j,plan:plan.plan,d0:MOIS,mode:mode||'virement',paye:[]};
      if(plan.recu){const v=await ins('ventes',{date:TODAY,prenom:p.prenom,offre:`Paiement 1/${n} · ${o.nom}`,montant:plan.plan[0],mode:mode||'virement',facture:false,prospect_id:p.id});S.ventes.unshift(v);x.paye=[MOIS]}
      await setReg('mensuels',{...mensuels(),[a.id]:x});
      await addNote(p,n>1?`Paiement en ${n} fois : ${plan.plan.map(v=>eur(v)).join(' + ')}, le ${plan.j} de chaque mois${plan.recu?' · 1er reçu':''}.`:`Paiement de ${eur(plan.plan[0])} pas encore reçu.`)}
    closeSheet();flash(p);render();countUp();setTimeout(()=>toast(mode==='stripe'?`${p.prenom} signé · ${eur(p.montant)} payé par Stripe`:plan?`${p.prenom} signé · ${plan.plan.length>1?plan.plan.length+' paiements suivis':'paiement attendu'} dans Athlètes → Mensualités`:`${p.prenom} signé · ${eur(p.montant)} reçu`),reduced?700:1800);return;
  }
  toast(k==='perdu'?`${p.prenom} classé perdu`:`${p.prenom} → ${etapeT(k)}`);render();openSheet(p.id);
}
// retour à l'étape d'avant (clic par erreur) : si la dernière note est ce passage, on l'efface ; sinon on note le retour
async function moveBack(p){
  const i=ETAPES.findIndex(e=>e.k===p.etape);if(i<1||FERME.includes(p.etape))return;
  const k=ETAPES[i-1].k,cur=p.etape;
  const patch={etape:k,chance:BASE[k],action:NEXT[k]||'',next_date:p.next_date&&diff(p.next_date)>=0?p.next_date:iso(d(2))};
  await upd('prospects',p.id,patch,p);
  const ns=notesOf(p),der=ns[0],pas=`« ${etapeT(k)} » → « ${etapeT(cur)} »`;
  if(der&&der.t===pas){await del('notes',der.id);ns.shift()}else await addNote(p,`Retour de « ${etapeT(cur)} » à « ${etapeT(k)} »`);
  toast(`${p.prenom} revenu à « ${etapeT(k)} »`);render();openSheet(p.id);
}
// ---------- tableau de closing ----------
// taux de closing (le même partout) : signés / R2 faits
function closingTout(){const L=S.prospects;return {sig:L.filter(p=>p.etape==='gagne').length,r2f:L.filter(p=>p.etape==='gagne'||atteint(p)>=7).length}}
// comptes Insta contactés → combien ont répondu (fiche prospect liée, ou même @), par source de récolte
function repSources(){
  const ins=new Set(S.prospects.map(p=>String(p.insta||'').toLowerCase().replace('@','')).filter(Boolean)),ids=new Set(S.prospects.map(p=>p.id));
  const c={};S.ig.filter(x=>x.fait).forEach(x=>{const v=provOf(x);const m=v.src.match(/@[\w.]+/);let k=m?m[0]:v.src.replace(/\s*\(.*$/,'').trim()||'Autre';if(k.length>40)k=k.slice(0,40)+'…';const r=(x.prospect_id&&ids.has(x.prospect_id))||ins.has(String(x.handle||'').toLowerCase());(c[k]=c[k]||{k,n:0,r:0}).n++;if(r)c[k].r++});
  return Object.values(c).filter(s=>s.n>=5).sort((a,b)=>b.r/b.n-a.r/a.n||b.n-a.n).slice(0,6);
}
const igDe=p=>{const h=String(p.insta||'').toLowerCase();return S.ig.find(x=>x.prospect_id===p.id)||(h&&S.ig.find(x=>String(x.handle||'').toLowerCase()===h))};
const CALE=['nouveau','contacte','r1p','r1f','r2p'];                    // étapes où l'on peut caler un rendez-vous
const quelR=p=>['r1f','r2p','r2c','r2'].includes(p.etape)?'r2':'r1';
// le rendez-vous de l'étape en cours (agenda), sinon la date de la prochaine action
const rdvDe=p=>{const R=p.etape==='r1'?'R1':'R2';const e=S.agenda.filter(x=>x.pid===p.id&&x.k==='meet'&&String(x.t||'').startsWith(R)).sort((a,b)=>(b.d+b.h).localeCompare(a.d+a.h))[0];return e?{d:e.d,h:e.h}:{d:p.next_date,h:''}};
// rendez-vous passé : il faut dire s'il a eu lieu
const aConf=p=>{if(!['r1','r2c'].includes(p.etape))return false;const r=rdvDe(p);if(!r.d)return false;const n=diff(r.d);if(n<0)return true;if(n>0)return false;if(!r.h)return false;const [a,b]=plus(r.h,30).split(':').map(Number),t=new Date();return t.getHours()*60+t.getMinutes()>=a*60+b};
const LAB2K={};ETAPES.forEach(e=>LAB2K[e.t]=e.k);Object.assign(LAB2K,{'Premier message':'nouveau','Nouveau':'nouveau','Contacté':'contacte','R1 · découverte':'r1','R2 · offre':'r2c','Follow-up':'suivi'});
const RANG={};FLUX.forEach((k,i)=>RANG[k]=i);
// jusqu'où il est allé (même s'il est maintenant signé, à recontacter ou perdu), d'après son étape et son historique
function atteint(p){
  let r=Math.max(RANG[p.etape]??0,p.lm_envoye||p.source==='prepa'?1:0);
  for(const n of notesOf(p)){if(/^Retour de/.test(n.t))continue;
    for(const m of n.t.matchAll(/« ([^»]+) »/g)){const k=LAB2K[m[1]];if(k in RANG)r=Math.max(r,RANG[k])}
    if(/^R1 calé/.test(n.t))r=Math.max(r,3);if(/^R2 calé/.test(n.t))r=Math.max(r,6)}
  if(p.etape==='gagne')r=Math.max(r,4);
  return r;
}
const nbLapins=R=>S.prospects.reduce((s,p)=>s+notesOf(p).filter(n=>n.t.startsWith(R+' : pas venu')).length,0);
function piedFiche(p){
  const B=(a,t,pri)=>`<button class="btn${pri?' primary':''}" ${a}>${t}</button>`,cote=B('data-cote','Mettre de côté…');
  switch(p.etape){
    case 'nouveau':case 'contacte':return B('data-move="r1p"','R1 proposé',1)+cote;
    case 'r1p':return B('data-slots','Caler le R1',1)+cote;
    case 'r1':return B('data-rdvfait','R1 fait',1)+B('data-lapin','Pas venu')+cote;
    case 'r1f':return B('data-move="r2p"','R2 proposé',1)+B('data-move="gagne"','Signé dès le R1…')+cote;
    case 'r2p':return B('data-slots','Caler le R2',1)+cote;
    case 'r2c':return B('data-rdvfait','R2 fait',1)+B('data-lapin','Pas venu')+cote;
    case 'r2':return B('data-move="gagne"','Signé…',1)+B('data-nonsigne','Non signé…');
  }
  return cote;
}
async function rdvFait(p){
  const k=p.etape==='r1'?'r1f':'r2',from=p.etape;if(!['r1','r2c'].includes(from))return;
  await upd('prospects',p.id,{etape:k,chance:BASE[k],action:NEXT[k],next_date:k==='r1f'?TODAY:iso(d(2))},p);
  await addNote(p,`« ${etapeT(from)} » → « ${etapeT(k)} »`);
  toast(`${prenom(p.prenom)} : ${etapeT(k)} · ensuite : ${NEXT[k].charAt(0).toLowerCase()+NEXT[k].slice(1)}`);render();if(sheetId===p.id)openSheet(p.id);
}
async function lapin(p){
  const R=p.etape==='r1'?'R1':'R2',k=p.etape==='r1'?'r1p':'r2p',from=p.etape;if(!['r1','r2c'].includes(from))return;
  await upd('prospects',p.id,{etape:k,chance:BASE[k],action:'Reproposer un créneau',next_date:TODAY},p);
  await addNote(p,`${R} : pas venu. « ${etapeT(from)} » → « ${etapeT(k)} »`);
  toast(`${prenom(p.prenom)} pas venu au ${R} · repropose-lui un créneau`);render();if(sheetId===p.id)openSheet(p.id);
}
function openNonSigne(p,cote){
  showSheet(`<div class="sh"><div class="avb">${ini(p.prenom)}</div><div><h3>${esc(prenom(p.prenom))} : ${cote?'mettre de côté':'non signé'}</h3><span class="sub" style="color:var(--muted);font-size:12px">${cote?'pas prêt maintenant, ou perdu ?':'et maintenant ?'}</span></div>${X}</div>
  <div class="sb"><div class="lines" style="padding-top:10px">
    <button class="line raison" data-suivi><span class="l"><b style="font-weight:600">À recontacter plus tard</b><small>Tu mets la date et pourquoi : il remonte tout seul le jour venu.</small></span><span class="r">›</span></button>
    <button class="line raison" data-perdu><span class="l"><b style="font-weight:600">Perdu</b><small>Tu écris pourquoi et il sort du tableau.</small></span><span class="r">›</span></button>
  </div></div>
  <div class="sf"><button class="btn" data-open="${p.id}">Retour</button></div>`);
}
let crmVue=(()=>{try{return localStorage.qgCrmVue||'closing'}catch(_){return 'closing'}})();
const pc=(a,b)=>b?Math.round(a/b*100)+' %':'—';
const KG={nouveau:['nouveau'],contacte:['contacte'],r1:['r1p','r1'],r1f:['r1f'],r2c:['r2p','r2c'],r2:['r2']},KGT={nouveau:'A répondu',contacte:'Lead magnet envoyé',r1:'R1',r1f:'R1 fait',r2c:'R2',r2:'R2 fait'};
function carteK(p){
  const c=aConf(p),r=c?rdvDe(p):null,late=p.next_date&&diff(p.next_date)<0,today=p.next_date&&diff(p.next_date)===0;
  const etq=['r1p','r2p'].includes(p.etape)?'<span class="tag neutral">proposé</span>':['r1','r2c'].includes(p.etape)?'<span class="tag up">calé</span>':'';
  return `<div class="kc${c?' conf':''}"><button class="kn" data-open="${p.id}"><span class="t">${esc(p.prenom)}${etq}</span>${c?`<span class="s"><b>${p.etape==='r1'?'R1':'R2'} ${rel(r.d)}${r.h?' · '+r.h:''}</b> · il a eu lieu ?</span>`:`<span class="s">${esc(p.action||NEXT[p.etape]||'')}</span>`}${!c&&p.next_date?`<span class="d ${late?'bad':today?'warn':''}">${late?'En retard · ':''}${['r1','r2c'].includes(p.etape)?fmtJ(p.next_date):rel(p.next_date)}</span>`:''}</button>${c?`<span class="quick"><button class="btn sm" data-cfait="${p.id}">Fait</button><button class="btn sm" data-clapin="${p.id}">Pas venu</button></span>`:''}</div>`;
}
// ---------- périodes : semaine / mois / 3 mois / depuis le début ----------
let crmPer=(()=>{try{return localStorage.qgCrmPer||'semaine'}catch(_){return 'semaine'}})(),perOff=0;
const PERS=[['semaine','Semaine'],['mois','Mois'],['3mois','3 mois'],['tout','Tout']];
const moisC=x=>x.toLocaleDateString('fr-FR',{month:'short'}).replace('.','');
function fenetre(mode,off){
  if(mode==='semaine'){const m=debSem(off),e=new Date(m);e.setDate(m.getDate()+6);const a=iso(m),b=iso(e);return {a,b,lab:off===0?'Cette semaine':off===-1?'La semaine dernière':'Semaine du '+fmtS(a),sub:fmtS(a)+' → '+fmtS(b),court:fmtS(a),avant:'la semaine d\'avant'}}
  if(mode==='mois'){const m=new Date(T0.getFullYear(),T0.getMonth()+off,1,12),e=new Date(m.getFullYear(),m.getMonth()+1,0,12);const L=m.toLocaleDateString('fr-FR',{month:'long',year:'numeric'});return {a:iso(m),b:iso(e),lab:off===0?'Ce mois-ci':L.charAt(0).toUpperCase()+L.slice(1),sub:off===0?L:'',court:moisC(m)+(m.getFullYear()!==T0.getFullYear()?' '+m.getFullYear():''),avant:'le mois d\'avant'}}
  const m=new Date(T0.getFullYear(),T0.getMonth()+off*3-2,1,12),e=new Date(T0.getFullYear(),T0.getMonth()+off*3+1,0,12);
  return {a:iso(m),b:iso(e),lab:off===0?'Ces 3 derniers mois':moisC(m)+' → '+moisC(e)+' '+e.getFullYear(),sub:off===0?moisC(m)+' → '+moisC(e)+' '+e.getFullYear():'',court:moisC(m)+'–'+moisC(e),avant:'les 3 mois d\'avant'};
}
// ce qui s'est passé, daté : chaque passage d'étape (d'après l'historique), une fois par jour et par prospect
const EVL={'Premier message':'nouveau','A répondu':'nouveau','Lead magnet envoyé':'contacte','R1 proposé':'r1p','R1 calé':'r1','R1 · découverte':'r1','R1 fait':'r1f','R2 proposé':'r2p','R2 calé':'r2c','R2 · offre':'r2c','R2 fait':'r2','Signé':'gagne','À recontacter':'suivi','Follow-up':'suivi','Perdu':'perdu'};
const RANGG={...RANG,gagne:FLUX.length},recul=(de,vers)=>de in RANGG&&vers in RANGG&&RANGG[vers]<RANGG[de];
function evts(p){
  const E=new Set(),add=(k,x)=>{if(x)E.add(k+'|'+x)};
  add('nouveau',(p.created_at||'').slice(0,10));if(p.lm_envoye)add('contacte',p.lm_envoye);
  // qg-v55 : un retour en arrière (correction, ex. « R2 calé » → « R2 proposé ») n'est pas un événement de la période
  for(const h of S.eh||[])if(h.prospect_id===p.id&&h.vers!=='nouveau'&&!recul(h.de,h.vers))add(h.vers,h.jour);
  for(const n of notesOf(p)){const t=n.t;
    if(/^R1 : pas venu/.test(t)){add('lapin1',n.d);continue}if(/^R2 : pas venu/.test(t)){add('lapin2',n.d);continue}
    if(/^Retour de|on reprend le contact/.test(t))continue;
    if(/^R1 calé/.test(t))add('r1',n.d);if(/^R2 calé/.test(t))add('r2c',n.d);
    const m=t.match(/^« [^»]+ » → « ([^»]+) »/);if(m&&EVL[m[1]])add(EVL[m[1]],n.d)}
  return [...E].map(x=>{const [k,dd]=x.split('|');return {k,d:dd}});
}
const dmSur=w=>Object.entries(S.dm).filter(([j])=>j>=w.a&&j<=w.b).reduce((s,[,v])=>s+(+v||0),0);
function compteur(){
  const EV=S.prospects.flatMap(evts);
  const n=(k,w)=>EV.filter(e=>e.k===k&&e.d>=w.a&&e.d<=w.b).length;
  const ca=w=>S.ventes.filter(v=>v.date>=w.a&&v.date<=w.b).reduce((s,v)=>s+(+v.montant||0),0);
  return {n,ca};
}
function delta(a,b,avant){if(a===b)return `<span class="tag neutral" title="pareil que ${avant}">=</span>`;return `<span class="tag ${a>b?'up':'bad'}" title="${b} ${avant}">${a>b?'+':'−'}${Math.abs(a-b)}</span>`}
// qg-v56 : la période en cours se compare à la période d'avant « à date égale » (autant de jours écoulés), ou à la période d'avant entière
let perCmp=(()=>{try{return localStorage.qgPerCmp||'egal'}catch(_){return 'egal'}})();
const perEnCours=w=>perOff===0&&TODAY<w.b;
function fenAvant(w){
  const p=fenetre(crmPer,perOff-1);if(!perEnCours(w)||perCmp!=='egal')return p;
  const j=Math.round((new Date(TODAY+'T12:00:00')-new Date(w.a+'T12:00:00'))/864e5),t=new Date(p.a+'T12:00:00');t.setDate(t.getDate()+j);const b=iso(t);
  return b>=p.b?p:{...p,b,avant:p.avant+' au même jour'};
}
function vPeriode(){
  const w=fenetre(crmPer,perOff),wp=fenAvant(w),{n,ca}=compteur();
  const r1=n('r1',w),r1f=n('r1f',w),l1=n('lapin1',w),r2c=n('r2c',w),r2f=n('r2',w),l2=n('lapin2',w),sg=n('gagne',w);
  const K=(lab,k,sub)=>`<div class="kpi"><span class="lab">${lab}${delta(n(k,w),n(k,wp),wp.avant)}</span><span class="val">${n(k,w)}</span><span class="sub">${sub}</span></div>`;
  const ST=[...FLUX,'gagne'].map(k=>({k,t:k==='nouveau'?'Ont répondu':etapeT(k),a:n(k,w),b:n(k,wp)})).concat([{k:'suivi',t:'Mis à recontacter',a:n('suivi',w),b:n('suivi',wp)},{k:'perdu',t:'Perdus',a:n('perdu',w),b:n('perdu',wp)}]);
  const mx=Math.max(1,...ST.map(x=>Math.max(x.a,x.b)));
  const NH=crmPer==='semaine'?8:crmPer==='mois'?6:4,H=[];for(let i=0;i<NH;i++)H.push(fenetre(crmPer,perOff-i));
  const COLS=[['nouveau','Réponses'],['contacte','LM'],['r1','R1 calés'],['r1f','R1 faits'],['r2c','R2 calés'],['r2','R2 faits'],['gagne','Signés']];
  return `<div class="kpis ck">
    <div class="kpi"><span class="lab">Premiers messages envoyés${delta(dmSur(w),dmSur(wp),wp.avant)}</span><span class="val">${dmSur(w)}</span><span class="sub">${n('nouveau',w)} ont répondu${dmSur(w)?' ('+pc(n('nouveau',w),dmSur(w))+')':''} · ${n('contacte',w)} lead magnet${n('contacte',w)>1?'s':''}</span></div>
    ${K('R1 calés','r1',`${r1f} fait${r1f>1?'s':''} · ${l1} pas venu${l1>1?'s':''}${r1f+l1?' · présence '+pc(r1f,r1f+l1):''}`)}
    ${K('R2 calés','r2c',`${r2f} fait${r2f>1?'s':''} · ${l2} pas venu${l2>1?'s':''}${r2f+l2?' · présence '+pc(r2f,r2f+l2):''}`)}
    ${K('Signés','gagne',`${eur(ca(w))} encaissés${r2f?' · closing '+pc(sg,r2f):''}`)}</div>
  <section class="block"><div class="bh"><h2 class="t">Ce qui s'est passé · ${esc(w.lab.charAt(0).toLowerCase()+w.lab.slice(1))}</h2><span class="sub" style="color:var(--muted);font-size:12px">à droite : l'écart avec ${esc(wp.avant)}</span></div>
    <div class="fun"><div class="fs fp dmrow"><span class="l">1ers messages envoyés</span><span class="bar"></span><span class="n num">${dmSur(w)}</span><span class="p">${delta(dmSur(w),dmSur(wp),wp.avant)}</span></div>${ST.map(x=>`<button class="fs fp" data-cetape="${x.k}" title="Voir la liste « ${esc(etapeT(x.k))} »"><span class="l">${esc(x.t)}</span><span class="bar"><i class="st-${x.k}" style="width:${x.a?Math.max(2,x.a/mx*100):0}%"></i></span><span class="n num">${x.a}</span><span class="p">${delta(x.a,x.b,wp.avant)}</span></button>`).join('')}</div></section>
  <section class="block"><div class="bh"><h2 class="t">${crmPer==='semaine'?'Tes 8 dernières semaines':crmPer==='mois'?'Tes 6 derniers mois':'Tes 4 derniers trimestres'}</h2></div>
    <div class="hist"><table><thead><tr><th>${crmPer==='semaine'?'Semaine du':'Période'}</th><th class="r">1ers msg</th>${COLS.map(c=>`<th class="r">${c[1]}</th>`).join('')}<th class="r">Encaissé</th></tr></thead><tbody>
    ${H.map((h,i)=>`<tr class="${i===0?'on':''}" data-perhist="${perOff-i}"><td>${esc(h.court)}</td><td class="r num${dmSur(h)?'':' z'}">${dmSur(h)}</td>${COLS.map(c=>{const v=n(c[0],h);return `<td class="r num${v?'':' z'}">${v}</td>`}).join('')}<td class="r num${ca(h)?'':' z'}">${ca(h)?eur(ca(h)):'—'}</td></tr>`).join('')}</tbody></table></div></section>`;
}
// une ligne de l'historique : on affiche cette période-là
document.addEventListener('click',e=>{const r=e.target.closest('[data-perhist]');if(!r)return;perOff=+r.dataset.perhist;render();window.scrollTo({top:0,behavior:reduced?'auto':'smooth'})});
function perBar(){
  const w=fenetre(crmPer,perOff);
  return `<div class="perbar"><div class="cvue per" role="tablist" aria-label="Période">${PERS.map(([k,t])=>`<button role="tab" aria-selected="${crmPer===k}" class="${crmPer===k?'on':''}" data-per="${k}">${t}</button>`).join('')}</div>
  ${crmPer!=='tout'?`<div class="pernav"><button class="ic" data-peroff="-1" aria-label="Période d'avant"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 6l-6 6 6 6"/></svg></button><span class="pl"><b>${esc(w.lab)}</b>${w.sub?`<small>${esc(w.sub)}</small>`:''}</span><button class="ic" data-peroff="1" aria-label="Période d'après" ${perOff>=0?'disabled':''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"/></svg></button>${perOff<0?'<button class="btn sm" data-peroff="0">Revenir à aujourd\'hui</button>':''}</div>`:''}${crmPer!=='tout'&&perEnCours(w)?`<div class="cvue per" role="group" aria-label="Comparer avec la période d'avant">${[['egal','À date égale'],['entier','Période entière']].map(([k,t])=>`<button aria-pressed="${perCmp===k}" class="${perCmp===k?'on':''}" data-percmp="${k}" title="${k==='egal'?'Comparer avec la période d\'avant au même jour':'Comparer avec toute la période d\'avant'}">${t}</button>`).join('')}</div>`:''}</div>`;
}
function vClosingAvecPertes(){return vClosing()+pertesHTML(false)}
function vClosing(){
  const all=S.prospects,A=all.map(p=>[p,atteint(p)]);
  const nb=i=>A.filter(([p,r])=>r>=i).length,sig=all.filter(p=>p.etape==='gagne');
  const steps=FLUX.map((k,i)=>({k,t:k==='nouveau'?'Ont répondu':etapeT(k),n:nb(i)})).concat([{k:'gagne',t:'Signé',n:sig.length}]),mx=Math.max(1,steps[0].n);
  const r1f=nb(4),l1=nbLapins('R1'),r2f=A.filter(([p,r])=>r>=7||p.etape==='gagne').length,l2=nbLapins('R2');
  const conf=open_().filter(aConf),suiv=suivis(),dus=suiv.filter(p=>p.next_date&&diff(p.next_date)<=0).length;
  const parCol=k=>open_().filter(p=>KG[k].includes(p.etape)).sort((a,b)=>(aConf(b)-aConf(a))||(a.next_date||'9').localeCompare(b.next_date||'9'));
  const P_=crmPer!=='tout';
  return `${perBar()}${conf.length?`<section class="block conf"><div class="bh"><h2 class="t">Rendez-vous passés : ils ont eu lieu ?</h2><span class="badge">${conf.length}</span></div><div class="lines">${conf.map(relLine).join('')}</div></section>`:''}${P_?vPeriode():''}${P_?'':`<div class="kpis ck"><div class="kpi"><span class="lab">En cours</span><span class="val">${open_().length}</span><span class="sub">${open_().filter(p=>R1R2.includes(p.etape)).length} en rendez-vous</span></div>
    <div class="kpi"><span class="lab">Présence aux R1</span><span class="val">${pc(r1f,r1f+l1)}</span><span class="sub">${r1f} faits · ${l1} pas venu${l1>1?'s':''}</span></div>
    <div class="kpi"><span class="lab">Présence aux R2</span><span class="val">${pc(r2f,r2f+l2)}</span><span class="sub">${r2f} faits · ${l2} pas venu${l2>1?'s':''}</span></div>
    <div class="kpi"><span class="lab">Closing</span><span class="val">${pc(sig.length,r2f)}</span><span class="sub">${sig.length} signé${sig.length>1?'s':''} sur ${r2f} R2 faits</span></div></div>`}
  ${P_?'':`<section class="block"><div class="bh"><h2 class="t">Du premier message à la signature</h2><span class="sub" style="color:var(--muted);font-size:12px">combien sont arrivés au moins jusqu'à chaque étape</span></div>
    <div class="fun"><div class="fs dmrow"><span class="l">1ers messages envoyés</span><span class="bar"></span><span class="n num">${dmSur({a:'0000',b:'9999'})}</span><span class="p num"></span></div>${steps.map((s,i)=>`<button class="fs" data-cetape="${s.k}" title="Voir la liste « ${esc(s.t)} »"><span class="l">${esc(s.t)}</span><span class="bar"><i class="st-${s.k}" style="width:${Math.max(2,s.n/mx*100)}%"></i></span><span class="n num">${s.n}</span><span class="p num">${i?pc(s.n,steps[i-1].n):pc(s.n,dmSur({a:'0000',b:'9999'}))}</span></button>`).join('')}</div></section>`}
  <section class="block"><div class="bh"><h2 class="t">Prospects en cours</h2><span class="badge plain">${open_().length}</span><span class="sub" style="color:var(--muted);font-size:12px">de leur réponse à ton 1er message jusqu'au R2</span></div>
    <div class="kb">${Object.keys(KG).map(k=>{const L=parCol(k);return `<div class="kcol"><div class="kh"><span class="pill st-${k}">${KGT[k]}</span><span class="num">${L.length}</span></div><div class="kl">${L.map(carteK).join('')||'<p class="kv0">—</p>'}</div></div>`}).join('')}</div></section>
  `;
}
// Transfos (photos avant/après + résultat), gardées dans reglages « transfos », chargées seulement quand on en a besoin
const TR={l:null};
const trMed=(src,alt)=>/\.mp4($|\?)/i.test(src)?`<video src="${src}" muted loop autoplay playsinline preload="metadata" aria-label="${alt}"></video>`:`<img src="${src}" alt="${alt}">`;
async function trLoad(){if(TR.l)return TR.l;const r=await q(T('reglages').select('valeur').eq('cle','transfos'));TR.l=(r[0]&&r[0].valeur)||[];return TR.l}
async function trSave(l){await q(T('reglages').upsert({cle:'transfos',valeur:l}));TR.l=l}
const motsDe=t=>norm(t).split(/[^a-z0-9]+/).filter(w=>w.length>2);
// celles choisies pour ce prospect, sinon les 2 qui ressemblent le plus à son objectif
function trPour(p,l){const ch=(S.reg.transfos_choix||{})[p.id];if(ch)return l.filter(x=>ch.includes(x.id));const o=motsDe(p.objectif);return [...l].map(x=>({x,s:motsDe(x.mots+' '+x.titre).filter(w=>o.includes(w)).length})).sort((a,b)=>b.s-a.s).slice(0,2).map(y=>y.x)}
async function openPresent(p){
  const o=S.offres.find(x=>x.nom===p.offre)||S.offres.find(x=>x.prix===p.montant)||{nom:p.offre||'',prix:p.montant,jours:91};
  const choix=selSvc(p);
  let g=[];try{g=trPour(p,await trLoad())}catch(_){}
  const o2=offre2De(p),opts=o2?[{nom:o.nom,prix:p.montant||o.prix,jours:o.jours||91},o2].sort((a,b)=>moisDe(a)-moisDe(b)):[];
  const el=$('present');el.hidden=false;
  el.innerHTML=`<div class="pin">
    <div class="ph"><img src="logo.png" alt=""><div><div class="k">OFFRE LEGACY</div><div class="sub" style="color:var(--muted);font-size:12px">préparée pour ${esc(prenom(p.prenom))} · ${fmtS(TODAY)}</div></div><span class="spacer"></span><button class="ic" data-pclose aria-label="Fermer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
    <div><h2>${esc(prenom(p.prenom))}, on construit ta legacy.</h2><div class="obj" style="margin-top:8px">Objectif : ${esc(p.objectif||'—')}</div></div>
    ${g.length?`<div><h3>Des athlètes partis du même point</h3><div class="trf">${g.map(x=>`<figure><div class="ph2">${x.avant?trMed(x.avant,'Avant'):''}${x.apres?trMed(x.apres,'Après'):''}</div><figcaption><b>${esc(x.titre)}</b>${esc(x.prenom||'')}</figcaption></figure>`).join('')}</div><p class="tzh">Touche une vidéo ou une photo pour l'agrandir</p></div>`:''}
    <div><h3>Ce à quoi tu vas avoir accès</h3><div class="svc">${choix.map(s=>`<div class="it">${esc(s)}</div>`).join('')}</div></div>
    <div class="pend"><button class="btn primary" data-pprix>Voir l'offre</button>${o2?`<div id="pprix" hidden><div class="prices">${opts.map((x,i)=>`<button class="price opt" data-pchoix="${i}"><small>${esc(x.nom)}</small><b class="num">${eur(x.prix)}</b><small>pour ${moisDe(x)} mois</small><span class="choix">✓ Ton choix</span></button>`).join('')}</div></div>`:`<div class="price" id="pprix" hidden><small>${o.jours||91} jours · paiement en une fois</small><b class="num">${eur(p.montant||o.prix)}</b></div>`}</div>
    </div>`;
  // le prix n'apparaît qu'à la fin, quand il clique sur « Voir l'offre » (ordre du R2 : transfos → accès → démo en direct → prix)
  el.querySelector('[data-pprix]').addEventListener('click',e=>{e.currentTarget.hidden=true;const pr=$('pprix');pr.hidden=false;pr.scrollIntoView({behavior:'smooth',block:'center'})});
  // 2 formules : le prospect choisit en direct → elle devient l'offre de sa fiche (lien de paiement, contrat, vente), l'autre reste en 2e choix
  el.querySelectorAll('[data-pchoix]').forEach(b=>b.addEventListener('click',async()=>{const x=opts[+b.dataset.pchoix];el.querySelectorAll('[data-pchoix]').forEach(y=>y.classList.toggle('on',y===b));
    if(x.nom===p.offre&&x.prix===p.montant)return;const autre=opts.find(y=>y!==x);await upd('prospects',p.id,{offre:x.nom,montant:x.prix},p);await setReg('offre2',{...(S.reg.offre2||{}),[p.id]:autre});await addNote(p,`Formule choisie au R2 : ${x.nom} · ${eur(x.prix)}.`);render()}));
  // zoom plein écran sur une transfo (clic = agrandir, clic / Échap = fermer)
  el.querySelectorAll('.trf img,.trf video').forEach(m=>m.addEventListener('click',()=>{const z=document.createElement('div');z.className='tz';const c=m.cloneNode();if(c.tagName==='VIDEO'){c.muted=true;c.loop=true;c.autoplay=true;c.playsInline=true;c.controls=true}z.appendChild(c);const fin=()=>{z.remove();document.removeEventListener('keydown',k)};const k=e=>{if(e.key==='Escape')fin()};z.addEventListener('click',e=>{if(e.target===z)fin()});document.addEventListener('keydown',k);document.body.appendChild(z);c.play&&c.play().catch(()=>{})}));
  sheetId=p.id;
}
const selSvc=p=>{const all=SERVICES();const v=(p.services||[]).map(x=>typeof x==='number'?all[x]:x).filter(Boolean);return p.offre_prete?v:all};
// 2e formule proposée au R2 (ex. 3 mois ou 6 mois) : reglages.offre2 = { id prospect : { nom, prix, jours } }
// durée affichée : « 6 mois » écrit dans le nom de l'offre fait foi, sinon les jours
const moisDe=x=>{const m=String(x.nom||'').match(/(\d+)\s*mois/i);return m?+m[1]:Math.max(1,Math.round((x.jours||91)/30.4))};
const offre2De=p=>{const x=(S.reg.offre2||{})[p.id];return x&&x.nom&&+x.prix>0?x:null};
function openPrep(p){
  sheetId=p.id;const o=offreOf(p),choix=selSvc(p),o2=offre2De(p);
  showSheet(`<div class="sh"><div class="avb">${ini(p.prenom)}</div><div><h3>Offre de ${esc(prenom(p.prenom))}</h3><span class="sub" style="color:var(--muted);font-size:12px">préparée avant l'appel · lui ne voit que le résultat</span></div>${X}</div>
  <form class="sb form" id="pform"><div class="field"><label for="pf-of">Formule</label><select class="inp" id="pf-of">${S.offres.map(x=>`<option value="${x.id}" ${x.nom===o.nom?'selected':''}>${esc(x.nom)} · ${eur(x.prix)}</option>`).join('')}</select></div>
  <div class="field"><label for="pf-px">Prix pour ${esc(prenom(p.prenom))} (€, en une fois)</label><input class="inp" id="pf-px" type="number" required value="${p.montant||o.prix}"></div>
  <div class="field"><label for="pf-of2">2e formule au choix (optionnel)</label><select class="inp" id="pf-of2"><option value="">Une seule formule</option>${S.offres.map(x=>`<option value="${x.id}" ${o2&&x.nom===o2.nom?'selected':''}>${esc(x.nom)} · ${eur(x.prix)}</option>`).join('')}</select></div>
  <div class="field" id="pf-px2w" ${o2?'':'hidden'}><label for="pf-px2">Prix de la 2e formule (€, en une fois)</label><input class="inp" id="pf-px2" type="number" value="${o2?o2.prix:''}"></div>
  <div class="field"><label>Ce que tu lui proposes</label><div class="prepsvc">${SERVICES().map((x,i)=>`<label><input type="checkbox" value="${i}" ${choix.includes(x)?'checked':''}>${esc(x)}</label>`).join('')}</div></div><div class="field" id="pf-tr"></div></form>
  <div class="sf"><button class="btn primary" form="pform" type="submit" data-then="present">Enregistrer et présenter</button><button class="btn" form="pform" type="submit">Enregistrer</button></div>`);
  trLoad().then(l=>{const box=$('pf-tr');if(!box||!l.length)return;const sel=trPour(p,l).map(x=>x.id);box.innerHTML=`<label>Transfos à montrer</label><div class="prepsvc">${l.map(x=>`<label><input type="checkbox" data-tr value="${x.id}" ${sel.includes(x.id)?'checked':''}>${esc(x.titre)}${x.prenom?' · '+esc(x.prenom):''}</label>`).join('')}</div>`}).catch(()=>{});
  $('pf-of').addEventListener('change',e=>{const x=S.offres.find(y=>y.id===e.target.value);if(x)$('pf-px').value=x.prix});
  $('pf-of2').addEventListener('change',e=>{const x=S.offres.find(y=>y.id===e.target.value);$('pf-px2w').hidden=!x;if(x)$('pf-px2').value=x.prix});
  $('pform').addEventListener('submit',async e=>{e.preventDefault();const x=S.offres.find(y=>y.id===$('pf-of').value)||o;const svc=[...sheet.querySelectorAll('.prepsvc input:checked:not([data-tr])')].map(c=>+c.value);const prix=+$('pf-px').value||x.prix;
    await upd('prospects',p.id,{offre:x.nom,montant:prix,services:svc,offre_prete:true},p);const x2=S.offres.find(y=>y.id===$('pf-of2').value),px2=+$('pf-px2').value||(x2&&x2.prix);const O2={...(S.reg.offre2||{})};if(x2&&px2)O2[p.id]={nom:x2.nom,prix:px2,jours:x2.jours||91};else delete O2[p.id];if(JSON.stringify(O2)!==JSON.stringify(S.reg.offre2||{}))await setReg('offre2',O2);const trc=[...sheet.querySelectorAll('[data-tr]')];if(trc.length)await setReg('transfos_choix',{...(S.reg.transfos_choix||{}),[p.id]:trc.filter(c=>c.checked).map(c=>c.value)});await addNote(p,`Offre perso préparée : ${x.nom} · ${eur(prix)}${offre2De(p)?' ou '+offre2De(p).nom+' · '+eur(offre2De(p).prix):''} · ${svc.length} services.`);
    if(e.submitter&&e.submitter.dataset.then==='present'){closeSheet();render();openPresent(p)}else{render();openSheet(p.id);toast('Offre enregistrée')}});
}
function closePresent(){const el=$('present');el.hidden=true;el.innerHTML=''}

// ---------- dictée ----------
function parseDictee(txt){
  let o=' '+txt.replace(/[’]/g,"'")+' ';const low=()=>o.toLowerCase();let date=null,h=null,e=null;
  const cut=m=>{o=o.replace(new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i'),' ')};
  const MOIS={janvier:0,'février':1,fevrier:1,mars:2,avril:3,mai:4,juin:5,juillet:6,'août':7,aout:7,septembre:8,octobre:9,novembre:10,'décembre':11,decembre:11};
  let m=low().match(/\b(?:le\s+)?(\d{1,2})(?:er)?\s+(janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre)\b/);
  if(m){let dt=new Date(T0.getFullYear(),MOIS[m[2]],+m[1],12);if(dt<T0-DAY)dt=new Date(T0.getFullYear()+1,MOIS[m[2]],+m[1],12);date=iso(dt);cut(m[0])}
  if(!date){m=low().match(/\bapr[èe]s[- ]demain\b/);if(m){date=iso(d(2));cut(m[0])}}
  if(!date){m=low().match(/\bdemain\b/);if(m){date=iso(d(1));cut(m[0])}}
  if(!date){m=low().match(/\baujourd'hui\b/);if(m){date=TODAY;cut(m[0])}}
  if(!date){const J=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'];m=low().match(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/);if(m){const k=((J.indexOf(m[1])-T0.getDay())+7)%7||7;date=iso(d(k));cut(m[0])}}
  const tm=x=>{const r=x.match(/(\d{1,2})\s*(?:h|:)?\s*(\d{2})?/);return r?String(+r[1]).padStart(2,'0')+':'+(r[2]||'00'):null};
  const H="(\\d{1,2}\\s*(?:h|:)\\s*(?:\\d{2})?|\\d{1,2}\\s*heures?(?:\\s*\\d{2})?)";
  m=low().match(new RegExp("\\bde\\s+"+H+"\\s*(?:à|a|jusqu'à)\\s+"+H));if(m){h=tm(m[1]);e=tm(m[2]);cut(m[0])}
  if(!h){m=low().match(new RegExp("(?:^|\\s)(?:à|a|vers)\\s+"+H));if(m){h=tm(m[1]);cut(m[0])}}
  if(!h){m=low().match(/(?:^|\s)(\d{1,2}\s*h\s*(?:\d{2})?)\s*(?:-|–|à|a|jusqu'à|et)?\s*(\d{1,2}\s*h\s*(?:\d{2})?)(?=\s|$|,)/);if(m){h=tm(m[1]);e=tm(m[2]);cut(m[0])}}
  if(!h){m=low().match(/(?:^|\s)(\d{1,2}\s*h\s*(?:\d{2})?)(?=\s|$|,)/);if(m){h=tm(m[1]);cut(m[0])}}
  let t=o.replace(/\s+/g,' ').replace(/^[\s,.:;]+|[\s,.:;]+$/g,'').replace(/^(?:le|la|une?|des?)\s+/i,'');t=t.charAt(0).toUpperCase()+t.slice(1);
  const L=t.toLowerCase();const k=/séance|seance|sport|entra|street|muscu|salle|compét|compet/.test(L)?'seance':/appel|visio|meet|\br1\b|\br2\b/.test(L)?'meet':/anniv|resto|famille|dentiste|médecin|medecin|vacances|perso/.test(L)?'perso':'task';
  return {date:date||TODAY,dated:!!date,h:h||'',e:e||(h?plus(h,60):''),t:t||'Sans titre',k};
}
function parseMulti(v){const out=[];v.split(/\s*(?:;|\n|,?\s*\bpuis\b|,?\s*\bensuite\b|,?\s*\bet après\b|,?\s*\bet aussi\b)\s*/i).map(x=>x.trim()).filter(Boolean).forEach(x=>{const r=parseDictee(x);if(!r.dated&&out.length)r.date=out[out.length-1].date;out.push(r)});return out}
function openDictee(){
  sheetId=null;
  showSheet(`<div class="sh"><div class="avb">${ICON.mic}</div><div><h3>Dicter</h3><span class="sub">« Demain 18 h séance Karim, puis jeudi 12 h appel Maëlle »</span></div>${X}</div>
  <div class="sb"><div class="g"><div style="display:flex;gap:6px"><input class="inp" id="dict-in" placeholder="Dis-le ou écris-le…" autocomplete="off"><button class="btn primary" data-mic aria-label="Parler">${ICON.mic}</button></div><p class="empty">Appuie sur le micro et parle, ou écris la phrase. Je comprends la date, l'heure et le titre. Plusieurs choses d'un coup : sépare-les par « puis » ou « ensuite ».</p></div>
  <div class="g" id="dict-prev" hidden></div></div>
  <div class="sf"><button class="btn primary" data-dictadd disabled>Ajouter à l'agenda</button></div>`);
  const inp=$('dict-in');inp.focus();inp.addEventListener('input',()=>previewDictee(inp.value));
}
function previewDictee(v){
  const box=$('dict-prev'),btn=sheet.querySelector('[data-dictadd]');if(!v.trim()){box.hidden=true;btn.disabled=true;dict=null;return}
  dict=parseMulti(v);box.hidden=!dict.length;btn.disabled=!dict.length;
  const KN={seance:'Séance',meet:'Appel / visio',task:'Tâche',perso:'Perso'};
  btn.textContent=dict.length>1?`Ajouter les ${dict.length} à l'agenda`:"Ajouter à l'agenda";
  box.innerHTML=`<h4>Ce que j'ai compris</h4><div class="lines">${dict.map(x=>`<div class="line"><span class="l"><b>${esc(x.t)}</b><small>${new Date(x.date+'T12:00:00').toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'})}${x.h?' · '+x.h+(x.e?' → '+x.e:''):' · toute la journée'}</small></span><span class="r"><span class="tag neutral">${KN[x.k]}</span></span></div>`).join('')}</div>`;
}
async function addEvent(e){const pre=!!e.gcal,tok=G.on&&!e.auto&&!pre?await gTok(true):null;const row={date:e.d,debut:e.h||null,fin:e.e||null,titre:e.t,sous_titre:e.s||null,type:e.k||'task',kind:e.kind||null,auto:!!e.auto,prospect_id:e.pid||null,gcal_id:e.gcal||null,meet_url:e.meet||null};if(e.df)row.date_fin=e.df;if(e.rep){row.repete=e.rep;if(e.rf)row.repete_fin=e.rf}const r=await ins('agenda',row);S.agenda.push(agMap({...r,gcal_id:e.gcal||null,meet_url:e.meet||null}));
  if(tok){const loc=S.agenda[S.agenda.length-1];const ge=await gPush(loc);if(ge&&ge.id){loc.gcal=ge.id;loc.meet=ge.hangoutLink||null;await upd('agenda',r.id,{gcal_id:ge.id,meet_url:loc.meet})}}
  else if(G.on&&!e.auto&&!pre)toast('Google Agenda à reconnecter (Agenda → Reconnecter)');
  return r}
function openEvent(id,od,mode){
  const s0=S.agenda.find(x=>x.id===id);if(!s0)return;popClose();const one=mode==='one';
  formSheet(one?`Modifier le ${fmtL(od)} seulement`:'Événement',evFields({...s0,d:one?od:s0.d,jour:!s0.h,rep:one?null:s0.rep},one),'Enregistrer',
    async g=>{const x=evVal(g);if(!x.t)return;
      if(one){await serieSauf(s0,od);await addEvent({...x,rep:null,rf:null,pid:s0.pid});closeSheet();render();toast('Enregistré pour ce jour-là');return}
      if(s0.rep&&!x.rep)s0._unrep=true;
      await upd('agenda',s0.id,agPatch(x,s0));Object.assign(s0,x);if(s0.gcal&&await gTok(true))await gPush(s0);closeSheet();render();toast('Enregistré')},
    one?'':`<button class="btn sm" data-delev="${s0.id}" style="margin-top:6px">Supprimer${s0.rep?' toute la série':''}</button>`);
  agFormSync();const k=$('g-k');if(k)k.dataset.touched='1';
}

// ---------- Assistant de réponse (IA) : capture d'une conversation IG/WhatsApp → 2-3 messages à renvoyer ----------
// L'analyse se fait dans la fonction Supabase « assistant-dm » (clé Anthropic dans les secrets Supabase, jamais ici).
const AS={imgs:[],texte:'',sel:'',consigne:'',res:null,busy:false,err:'',t0:0,timer:null};
const AI={ok:null,vu:false,err:false};
function aiPing(){if(AI.vu)return;AI.vu=true;SB.functions.invoke('assistant-dm',{body:{ping:true}}).then(({data,error})=>{if(error||!data){AI.err=true;return}AI.ok=!!data.ok}).catch(()=>{AI.err=true}).finally(()=>{if(route==='reglages')render();else if(route==='prospection')asRefresh()})}
const AS_INT={'ouvrir':'Ouvrir','relancer':'Relancer','curiosité':'Curiosité','qualifier':'Qualifier','valeur':'Donner de la valeur','lead magnet':'Lead magnet','appel R1':'Amener au R1','objection':'Objection','suivi':'Suivi','sortie':'Message de sortie'};
const asSel=()=>{const [k,id]=(AS.sel||'').split(':');return k==='p'?{p:S.prospects.find(x=>x.id===id)}:k==='i'?{i:S.ig.find(x=>x.id===id)}:{}};
const asHandle=()=>{const {p,i}=asSel();return (p&&p.insta)||(i&&i.handle)||''};
// Ce que l'IA reçoit de la fiche (jamais le téléphone, l'email ni le prix)
function asCtx(){
  const {p,i}=asSel();
  if(p)return {prenom:p.prenom,instagram:p.insta?'@'+p.insta:'',etape:etapeT(p.etape),prochaine_action:(p.action||NEXT[p.etape]||'')+(p.next_date?' ('+rel(p.next_date)+')':''),objectif:p.objectif||'',source:SRC[p.source]?SRC[p.source].t:'',video_d_origine:p.video_slug?videoT(p.video_slug):'',lead_magnet:p.lm_envoye?'vidéo envoyée le '+fmtS(p.lm_envoye):'pas encore envoyé',video_d_offre:p.vid_envoyee?'envoyée'+(p.vid_vue?', regardée':''):'',historique:notesOf(p).slice(0,12).map(n=>fmtS(n.d)+' : '+n.t)};
  if(i)return {instagram:'@'+i.handle,statut:'pas encore dans le CRM, dans la liste « à contacter »',provenance:i.provenance||'',deja_contacte:i.fait?'oui, le '+fmtS(i.fait_le||TODAY):'non',a_repondu:i.repondu?'oui':'non',temperature:i.chaud?'chaud':'tiède'};
  return null;
}
const asLien=m=>String(m||'').replace(/\[lien\]/gi,C.leadMagnet||'');
function asBlock(){
  const opts=`<option value="">Personne en particulier</option>${open_().length?`<optgroup label="Prospects">${[...open_(),...suivis()].map(p=>`<option value="p:${p.id}" ${AS.sel==='p:'+p.id?'selected':''}>${esc(p.prenom)}${p.insta?' · @'+esc(p.insta):''} · ${etapeT(p.etape)}</option>`).join('')}</optgroup>`:''}${S.ig.length?`<optgroup label="À contacter sur Instagram">${S.ig.map(x=>`<option value="i:${x.id}" ${AS.sel==='i:'+x.id?'selected':''}>@${esc(x.handle)}${x.fait?' · contacté':''}</option>`).join('')}</optgroup>`:''}`;
  const r=AS.res,L=r&&r.lecture;
  const tmp=t=>`<span class="tag ${t==='chaud'?'bad':t==='tiède'?'warn':'neutral'}">${esc(t)}</span>`;
  const out=AS.busy?`<p class="aswait"><span class="asdot"></span>L'IA lit la conversation… <span id="as-sec" class="num">${Math.round((Date.now()-AS.t0)/1000)} s</span><small>en général 20 à 40 secondes</small></p>`
    :AS.err?`<p class="empty" style="color:var(--red)">${esc(AS.err)}</p>`
    :r?`<div class="asread"><div class="quick">${tmp(L.temperature)}<span class="tag neutral">${esc(L.etape)}</span>${L.prenom?`<span class="tag neutral">${esc(L.prenom)}</span>`:''}</div>
        <p>${esc(L.resume)}</p>
        <dl class="kv"><dt>Objectif</dt><dd>${esc(L.objectif)}</dd>${(L.signaux||[]).length?`<dt>Ce qu'il a dit</dt><dd>${L.signaux.map(esc).join(' · ')}</dd>`:''}${L.a_eviter?`<dt>À éviter</dt><dd>${esc(L.a_eviter)}</dd>`:''}</dl></div>
      ${(r.reponses||[]).map((x,k)=>`<div class="asr"><div class="quick"><span class="tag ${k?'blue':'up'}">${k?'':'① '}${esc(AS_INT[x.intention]||x.intention)}</span><span class="when">${esc(x.quand||'')}</span></div>
        <div class="m" contenteditable="true" spellcheck="false" data-asmsg="${k}">${esc(asLien(x.message))}</div>
        <p class="why"><b>Levier</b> ${esc(x.levier)}</p><p class="why"><b>Pourquoi</b> ${esc(x.pourquoi)}</p>
        <div class="quick"><button class="btn sm primary" data-ascp="${k}">Copier</button><button class="btn sm" data-asig="${k}">${ICON.ig} Instagram</button><button class="btn sm" data-aswa="${k}">${ICON.wa} WhatsApp</button>${asSel().p?`<button class="btn sm" data-asnote="${k}">Noter envoyé</button>`:''}</div></div>`).join('')}
      ${r.conseil?`<p class="why" style="margin-top:12px"><b>Conseil</b> ${esc(r.conseil)}</p>`:''}
      <p class="empty" style="margin-top:10px">Tu peux retoucher un message avant de le copier.${r.cout_usd?` Coût de l'analyse ≈ ${String(r.cout_usd).replace('.',',')} $.`:''}</p>`
    :`<p class="empty">Envoie une capture de la conversation (ou de son profil, de son post ou de sa story pour un premier message). L'IA lit tout et te propose 2 ou 3 messages précis pour cette personne, avec l'intention et le levier utilisé.${AI.ok===false?'<br><span style="color:var(--amber)">Clé Anthropic pas encore collée dans Supabase : voir Réglages.</span>':''}</p>`;
  return `<section class="block" id="as"><div class="bh"><h2 class="t">Assistant de réponse</h2><span class="sub">capture d'une conversation → les meilleurs messages à renvoyer</span>${AS.res||AS.imgs.length||AS.texte?'<span class="right"><button class="btn sm" data-asreset>Effacer</button></span>':''}</div>
    <div class="asg"><div class="asin">
      <div class="quick"><label class="btn sm" for="as-file">Choisir une capture</label><input type="file" id="as-file" accept="image/*" multiple hidden><button class="btn sm" data-aspaste>Coller</button><span class="sub" style="color:var(--dim)">${AS.imgs.length?AS.imgs.length+' capture'+(AS.imgs.length>1?'s':'')+', dans l\'ordre':'jusqu\'à 6, dans l\'ordre'}</span></div>
      ${AS.imgs.length?`<div class="asthumbs">${AS.imgs.map((d,k)=>`<span class="asthumb"><img src="${d}" alt="Capture ${k+1}"><button data-asdel="${k}" aria-label="Retirer la capture ${k+1}">✕</button></span>`).join('')}</div>`:''}
      <textarea class="inp" id="as-txt" rows="3" placeholder="Ou colle le texte de la conversation">${esc(AS.texte)}</textarea>
      <div class="field"><label for="as-sel">Prospect (facultatif)</label><select class="inp" id="as-sel">${opts}</select></div>
      <div class="field"><label for="as-cons">Ce que tu veux (facultatif)</label><input class="inp" id="as-cons" placeholder="ex. l'amener au R1, il a une compète en mars" value="${esc(AS.consigne)}"></div>
      <div><button class="btn primary" data-asgo ${AS.busy?'disabled':''}>${AS.busy?'Analyse…':AS.res?'Refaire l\'analyse':'Analyser'}</button></div>
    </div><div class="asout">${out}</div></div></section>`;
}
function asRefresh(){const el=$('as');if(el&&route==='prospection')el.outerHTML=asBlock()}
async function asShrink(file){
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();await new Promise((ok,ko)=>{img.onload=ok;img.onerror=ko;img.src=url});
    const k=Math.min(1,2000/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');
    c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
    return c.toDataURL('image/jpeg',.85);
  }finally{URL.revokeObjectURL(url)}
}
async function asAdd(files){
  const L=[...files].filter(f=>/^image\//.test(f.type));if(!L.length)return false;
  for(const f of L){if(AS.imgs.length>=6){toast('6 captures maximum');break}try{AS.imgs.push(await asShrink(f))}catch(_){toast('Image illisible')}}
  AS.res=null;AS.err='';asRefresh();return true;
}
const asMsg=k=>{const el=document.querySelector(`[data-asmsg="${k}"]`);return el?el.innerText.trim():''};
async function asRun(){
  if(!AS.imgs.length&&!AS.texte.trim()){toast('Ajoute une capture ou colle la conversation');return}
  AS.busy=true;AS.err='';AS.t0=Date.now();asRefresh();
  clearInterval(AS.timer);AS.timer=setInterval(()=>{const e=$('as-sec');if(e)e.textContent=Math.round((Date.now()-AS.t0)/1000)+' s'},1000);
  try{
    const {data,error}=await SB.functions.invoke('assistant-dm',{body:{images:AS.imgs.map(d=>({type:'image/jpeg',data:d.split(',')[1]})),texte:AS.texte,prospect:asCtx(),consigne:AS.consigne}});
    if(error){let m='L\'assistant ne répond pas';try{m=(await error.context.json()).error||m}catch(_){}throw new Error(m)}
    if(!data||!data.reponses)throw new Error((data&&data.error)||'Pas de réponse');
    AS.res=data;
  }catch(e){AS.err=e.message||'Erreur'}
  finally{AS.busy=false;clearInterval(AS.timer);asRefresh();const o=document.querySelector('#as .asout');if(o&&matchMedia('(max-width:860px)').matches)o.scrollIntoView({behavior:reduced?'auto':'smooth',block:'start'})}
}
// Copier + ouvrir (synchrone : iPhone n'ouvre une fenêtre que pendant le geste)
function asClick(t){
  const cp=m=>{navigator.clipboard&&navigator.clipboard.writeText(m).catch(()=>{})};
  if(t.dataset.ascp!==undefined){const m=asMsg(t.dataset.ascp);navigator.clipboard?navigator.clipboard.writeText(m).then(()=>toast('Copié'),()=>toast('Sélectionne le texte pour le copier')):toast('Sélectionne le texte pour le copier');return true}
  if(t.dataset.asig!==undefined){const m=asMsg(t.dataset.asig),h=asHandle().replace('@','');cp(m);window.open(h?'https://ig.me/m/'+encodeURIComponent(h):'https://www.instagram.com/direct/inbox/','_blank','noopener');toast('Copié · colle-le dans Instagram');return true}
  if(t.dataset.aswa!==undefined){const m=asMsg(t.dataset.aswa),{p}=asSel();window.open(p&&p.tel?wa(p.tel,m):'https://wa.me/?text='+encodeURIComponent(m),'_blank','noopener');return true}
  return false;
}
// ---------- Stripe (liens de paiement) ----------
const offreOf=p=>S.offres.find(x=>x.nom===p.offre)||S.offres.find(x=>x.prix===p.montant)||{nom:p.offre||'Coaching',prix:p.montant,jours:91};
const STRIPE={ok:null,test:false,vu:false};
function stripePing(){if(STRIPE.vu)return;STRIPE.vu=true;SB.functions.invoke('stripe-lien',{body:{ping:true}}).then(({data,error})=>{if(error||!data){STRIPE.err=true;return}STRIPE.ok=!!data.ok;STRIPE.test=!!data.test;if(STRIPE.ok&&!STRIPE.test)S.offres.forEach(o=>{if(o.lien_stripe&&/\/test_/.test(o.lien_stripe)){o.lien_test=o.lien_stripe;o.lien_stripe=null}})}).catch(()=>{STRIPE.err=true}).finally(()=>{if(route==='reglages')render()})}
const stripeEtat=()=>STRIPE.ok===false?'clé secrète à coller dans Supabase (Edge Functions → Secrets)':STRIPE.test?'paiements de test, pas de vrai argent':'liens de paiement créés depuis l\'appli';
async function mkLien(nom,prix){
  const {data,error}=await SB.functions.invoke('stripe-lien',{body:{nom,prix}});
  if(error){let m='Stripe ne répond pas';try{m=(await error.context.json()).error||m}catch(_){}throw new Error(m)}
  if(!data||!data.url)throw new Error((data&&data.error)||'Lien non créé');return data;
}
const nomF=n=>/coaching|prépa/i.test(n)?n:'coaching '+n;
const payMsg=(p,nom,prix,url)=>`${prenom(p.prenom)}, comme convenu voici le lien pour régler ton ${nomF(nom)} (${eur(prix)}, en une fois) : ${url}\nDès que c'est fait, on démarre. Bienvenue dans la team LEGACY.`;
// lien d'une formule de la fiche : celui du catalogue si le prix est le même, sinon un lien sur mesure (gardé pour ne pas le recréer à chaque envoi)
// envoie UN lien (la formule choisie) : WhatsApp si numéro, sinon copié
async function envoyerLien(p,f,btn){const lab=btn&&btn.textContent;if(btn){btn.disabled=true;btn.textContent='Préparation…'}try{const u=await lienFormule(p,f,'p_'+p.id);const m=payMsg(p,f.nom,f.prix,u);if(p.tel)window.open(wa(p.tel,m),'_blank','noopener');else navigator.clipboard&&navigator.clipboard.writeText(m).catch(()=>{});await addNote(p,`Lien de paiement Stripe envoyé (${f.nom} · ${eur(f.prix)}).`);render();openSheet(p.id);toast(p.tel?'WhatsApp ouvert avec le lien':'Message + lien copiés')}catch(err){if(btn){btn.disabled=false;btn.textContent=lab}else openSheet(p.id);toast('Lien Stripe pas créé : '+err.message)}}
async function lienFormule(p,f,ref){const cat=S.offres.find(x=>x.nom===f.nom);if(cat&&cat.lien_stripe&&+cat.prix===+f.prix)return payUrl(cat.lien_stripe,ref);const L=S.reg.liens_perso||{},k=p.id+'|'+f.nom+'|'+f.prix;if(L[k])return payUrl(L[k],ref);const r=await mkLien(f.nom+' · '+prenom(p.prenom),+f.prix);await setReg('liens_perso',{...L,[k]:r.url});return payUrl(r.url,ref)}
const nextMeet=p=>S.agenda.filter(e=>e.pid===p.id&&e.meet&&diff(e.d)>=0).sort((a,b)=>(a.d+a.h).localeCompare(b.d+b.h))[0];

// ---------- LEGACY OS : dernière séance lue dans les Sheets BLOCK (serveur Apps Script existant, lecture seule) ----------
// Le code coach reste sur cet appareil (jamais dans la base). Même site que /prog et /os : leur code est repris s'il est déjà là.
const OS={url:C.osUrl||'',code:'',src:'',liste:null,t:0,busy:false,err:'',n:0};
try{OS.code=localStorage.getItem('qg_os_code')||'';OS.src=OS.code?'qg':'';if(!OS.code){OS.code=localStorage.getItem('lgcy-prog-code')||'';OS.src=OS.code?'prog':''}
  const c=JSON.parse(localStorage.getItem('qg_os')||'null');if(c){OS.liste=c.l;OS.t=c.t||0}}catch(_){}
const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
async function osApi(body){
  const r=await fetch(OS.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({...body,code:OS.code})});
  const j=await r.json();if(!j.ok)throw new Error(j.error||'réponse vide');return j;
}
const osLiens=()=>S.reg.os_liens||{};   // { id athlète QG : prénom dans LEGACY OS ('' = pas dans LEGACY OS) }
// L'athlète LEGACY OS qui correspond : choisi à la main, sinon même prénom (sans accents), s'il n'y en a qu'un.
function osDe(a){
  const L=OS.liste||[],l=osLiens();
  if(Object.prototype.hasOwnProperty.call(l,a.id))return l[a.id]?L.find(x=>norm(x.prenom)===norm(l[a.id]))||null:null;
  const n=norm(a.prenom),p=n.split(' ')[0];
  const m=L.filter(x=>{const o=norm(x.prenom);return o===n||o===p||o.split(' ')[0]===p&&n.startsWith(o)});
  return m.length===1?m[0]:null;
}
const JOURS={dimanche:0,lundi:1,mardi:2,mercredi:3,jeudi:4,vendredi:5,samedi:6};
// Même règle que l'app : une séance a eu lieu si sa difficulté est notée ou s'il y a au moins un RPE (des charges seules = notées à l'avance).
function derniereDe(f){
  let best=null;
  Object.values((f&&f.semaines)||{}).forEach(w=>{
    if(!w.date)return;
    (w.seances||[]).forEach(s=>{
      const fait=!!String(s.difficulte||'').trim()||(s.lignes||[]).some(l=>String(l.rpe1||'').trim()||String(l.rpeLast||'').trim());
      if(!fait)return;
      const j=norm(s.jour),k=Object.keys(JOURS).find(x=>j.includes(x));
      const dd=new Date(w.date+'T12:00:00');if(k)dd.setDate(dd.getDate()+((JOURS[k]-dd.getDay()+7)%7));
      const x=iso(dd);if(x<=TODAY&&(!best||x>best))best=x;
    });
  });
  return best;
}
// Records : meilleur 1RM estimé des séances FAITES sur les mouvements clés, et la progression depuis la 1re séance enregistrée
const RECS=[['Dips',/dip/],['Traction',/tract|pull/],['Muscle-up',/muscle/],['Squat',/squat/]];
function recsDe(f){
  const P={};
  Object.values((f&&f.semaines)||{}).forEach(w=>{
    if(!w.date||w.date>TODAY)return;
    (w.seances||[]).forEach(s=>{
      const fait=!!String(s.difficulte||'').trim()||(s.lignes||[]).some(l=>String(l.rpe1||'').trim()||String(l.rpeLast||'').trim());
      if(!fait)return;
      (s.lignes||[]).forEach(l=>{if(!(l.e1rm>0))return;const R=RECS.find(([,re])=>re.test(l.nom||''));if(!R)return;(P[R[0]]=P[R[0]]||[]).push({d:w.date,v:l.e1rm})});
    });
  });
  return RECS.map(([e])=>{const L=P[e];if(!L||!L.length)return null;L.sort((a,b)=>a.d.localeCompare(b.d));const d0=L[0].d,v0=Math.max(...L.filter(x=>x.d===d0).map(x=>x.v)),best=Math.max(...L.map(x=>x.v));const r=x=>Math.round(x*2)/2;return {e,v:r(best),g:r(best-v0)}}).filter(Boolean).slice(0,3);
}
function osSave(){try{localStorage.setItem('qg_os',JSON.stringify({l:(OS.liste||[]).map(x=>({prenom:x.prenom})),t:OS.t}))}catch(_){}}
async function osSync(force){
  if(!OS.url||!OS.code||OS.busy)return;
  if(!force&&Date.now()-OS.t<20*60000)return;   // une lecture toutes les 20 min suffit (les Sheets sont lourds à ouvrir)
  OS.busy=true;OS.err='';if(['athletes','reglages'].includes(route))render();
  try{
    const r=await osApi({action:'coachAthletes'});
    OS.liste=r.athletes||[];
    const todo=S.athletes.map(a=>({a,o:osDe(a)})).filter(x=>x.o&&x.o.code);
    OS.n=todo.length;let fautes=0;const recs={};
    const un=async({a,o})=>{try{
      const f=(await osApi({action:'coachFiche',athlete:o.code})).fiche;
      const dt=derniereDe(f);recs[a.id]=recsDe(f);
      if(dt&&dt!==a.derniere_seance)await upd('athletes',a.id,{derniere_seance:dt},a);
    }catch(e){fautes++;console.error('LEGACY OS',o.prenom,e)}};
    for(let i=0;i<todo.length;i+=3)await Promise.all(todo.slice(i,i+3).map(un));
    const R0=S.reg.os_records||{},R1={...R0,...recs};if(JSON.stringify(R1)!==JSON.stringify(R0))await setReg('os_records',R1);   // 3 à la fois : le serveur ouvre un Sheet par athlète
    OS.t=Date.now();if(fautes)OS.err=fautes+' fiche'+(fautes>1?'s':'')+' illisible'+(fautes>1?'s':'');
    if(OS.src==='prog'){try{localStorage.setItem('qg_os_code',OS.code)}catch(_){}OS.src='qg'}
    osSave();
  }catch(e){
    OS.err=String(e.message||e);
    if(/coach|code/i.test(OS.err)&&OS.src==='prog'){OS.code='';OS.src='';OS.err=''}   // le code de /prog n'était pas un code coach : on oublie
  }finally{OS.busy=false;if(['athletes','reglages','dashboard'].includes(route))render()}
}
const osEtat=()=>!OS.url?'adresse du serveur à ajouter dans config.js':!OS.code?'ton code coach LEGACY OS, une seule fois sur cet appareil':OS.busy?'lecture des Sheets en cours…':OS.err&&!OS.t?OS.err:`${OS.n||0} athlète${OS.n>1?'s':''} relié${OS.n>1?'s':''}${OS.t?' · lu '+relT(OS.t):''}${OS.err?' · '+OS.err:''}`;
const relT=t=>{const m=Math.round((Date.now()-t)/60000);return m<1?"à l'instant":m<60?`il y a ${m} min`:`il y a ${Math.round(m/60)} h`};
const osTag=()=>!OS.code?'<button class="btn sm primary" data-oscode>Relier LEGACY OS</button>':OS.busy?'<span class="tag neutral">Lecture…</span>':OS.err&&!OS.t?`<span class="tag bad">Erreur</span><button class="btn sm" data-oscode>Changer le code</button>`:`<span class="tag up">Relié</span><button class="btn sm" data-ossync>Actualiser</button>`;

// ---------- Google Agenda + Meet (navigateur seulement, jeton 1 h) ----------
const G={cid:(window.LEGACY_CFG||{}).gcalClientId||'',on:false,tok:null,exp:0,tc:null,cache:{},busy:{}};
const GAPI='https://www.googleapis.com/calendar/v3/calendars/primary/events';
try{const x=JSON.parse(localStorage.getItem('qg_g')||'null');if(x&&G.cid){G.on=true;G.tok=x.t;G.exp=x.e||0}}catch(_){}
function gSave(){try{G.on?localStorage.setItem('qg_g',JSON.stringify({t:G.tok,e:G.exp})):localStorage.removeItem('qg_g')}catch(_){}}
const gValid=()=>G.tok&&Date.now()<G.exp-60000;
function gLib(){return window.google&&google.accounts&&google.accounts.oauth2?Promise.resolve():new Promise((ok,ko)=>{const s=document.createElement('script');s.src='https://accounts.google.com/gsi/client';s.onload=ok;s.onerror=ko;document.head.appendChild(s)})}
gLib().catch(()=>{});
function gTok(interactive,consent){
  if(gValid())return Promise.resolve(G.tok);
  if(!interactive||!G.cid)return Promise.resolve(null);
  const run=()=>new Promise(ok=>{
    const done=r=>{if(r&&r.access_token){G.tok=r.access_token;G.exp=Date.now()+(+r.expires_in||3600)*1000;G.on=true;gSave();ok(G.tok)}else ok(null)};
    if(!G.tc)G.tc=google.accounts.oauth2.initTokenClient({client_id:G.cid,scope:'https://www.googleapis.com/auth/calendar.events',callback:done,error_callback:()=>ok(null)});
    G.tc.callback=done;G.tc.error_callback=()=>ok(null);
    G.tc.requestAccessToken({prompt:consent?'consent':''});
  });
  return window.google&&google.accounts&&google.accounts.oauth2?run():gLib().then(run).catch(()=>null);
}
async function gConnect(){if(!G.cid){toast('ID client Google manquant dans config.js');return}const t=await gTok(true,!G.on);if(t){G.cache={};toast('Google Agenda relié');render()}else toast('Connexion Google annulée')}
function gOut(){try{G.tok&&google.accounts.oauth2.revoke(G.tok,()=>{})}catch(_){}G.on=false;G.tok=null;G.exp=0;G.cache={};gSave();render();toast('Google Agenda déconnecté')}
async function gApi(path,opt={}){
  const t=await gTok(false);if(!t)return null;
  const r=await fetch(GAPI+path,{...opt,headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'}});
  if(r.status===401){G.tok=null;G.exp=0;gSave();return null}
  if(!r.ok||r.status===204)return r.ok?{}:null;return r.json();
}
function gBody(e){
  const b={summary:e.t,description:(e.s||'')+'\nLEGACY QG'};
  if(e.h){const fin=e.e&&e.e>e.h?e.e:plus(e.h,30);b.start={dateTime:`${e.d}T${e.h}:00`,timeZone:'Europe/Paris'};b.end={dateTime:`${e.d}T${fin}:00`,timeZone:'Europe/Paris'}}
  else{const n=new Date((e.df&&!e.rep&&e.df>e.d?e.df:e.d)+'T12:00:00');n.setDate(n.getDate()+1);b.start={date:e.d};b.end={date:iso(n)};b.transparency='transparent'}
  if(e.rep)b.recurrence=gRec(e);
  return b;
}
// répétition → règle Google (RRULE) + jours retirés de la série (EXDATE)
const gRec=e=>{const R={jour:'FREQ=DAILY',lunven:'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',semaine:'FREQ=WEEKLY',an:'FREQ=YEARLY'}[e.rep];if(!R)return [];const u=e.rf?e.rf.replace(/-/g,'')+(e.h?'T225959Z':''):'';const L=['RRULE:'+R+(u?';UNTIL='+u:'')];const sf=(e.sauf||[]).filter(Boolean);
  if(sf.length)L.push(e.h?'EXDATE;TZID=Europe/Paris:'+sf.map(x=>x.replace(/-/g,'')+'T'+e.h.replace(':','')+'00').join(','):'EXDATE;VALUE=DATE:'+sf.map(x=>x.replace(/-/g,'')).join(','));return L};
async function gPush(e){
  try{
    if(e.gcal){const cur=await gApi('/'+encodeURIComponent(e.gcal)),ext=!cur||!/LEGACY QG/.test(cur.description||''),b=gBody(e);if(e._unrep){b.recurrence=[];delete e._unrep}const r=await gApi('/'+encodeURIComponent(e.gcal),{method:'PATCH',body:JSON.stringify(ext?{start:b.start,end:b.end}:b)});G.cache={};return r}
    const b=gBody(e);if(e.k==='meet')b.conferenceData={createRequest:{requestId:'qg-'+e.id,conferenceSolutionKey:{type:'hangoutsMeet'}}};
    const r=await gApi('?conferenceDataVersion=1',{method:'POST',body:JSON.stringify(b)});G.cache={};return r;
  }catch(err){console.error(err);return null}
}
async function gDel(id){try{let ext=false;if(await gTok(true)){const cur=await gApi('/'+encodeURIComponent(id));ext=!!cur&&!/LEGACY QG/.test(cur.description||'');if(cur&&!ext)await gApi('/'+encodeURIComponent(id),{method:'DELETE'})}G.cache={};return ext?'ext':''}catch(err){console.error(err);return ''}}
function gLoad(mon){
  const k=iso(mon);if(!G.on||!gValid())return Promise.resolve(null);if(G.cache[k])return Promise.resolve(G.cache[k]);if(G.busy[k])return G.busy[k];
  const end=new Date(mon);end.setDate(mon.getDate()+7);
  return G.busy[k]=gApi(`?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${encodeURIComponent(new Date(k+'T00:00:00').toISOString())}&timeMax=${encodeURIComponent(new Date(iso(end)+'T00:00:00').toISOString())}`).then(r=>{
    delete G.busy[k];if(!r||!r.items)return null;
    G.cache[k]=r.items.filter(x=>x.status!=='cancelled').map(x=>{const s=x.start||{},f=x.end||{};const ds=s.dateTime?new Date(s.dateTime):null,df=f.dateTime?new Date(f.dateTime):null;
      return {id:x.id,g:true,k:'gg',rid:x.recurringEventId||null,df:!ds&&f.date?iso(new Date(new Date(f.date+'T12:00:00').getTime()-DAY)):null,d:ds?iso(ds):s.date,h:ds?ds.toTimeString().slice(0,5):'',e:df?df.toTimeString().slice(0,5):'',t:x.summary||'(sans titre)',s:'Google Agenda',url:x.htmlLink,meet:x.hangoutLink||null,ext:!/LEGACY QG/.test(x.description||''),cal:/calendly/i.test(x.description||''),who:(x.attendees||[]).filter(a=>!a.self).map(a=>(a.displayName||'')+' '+(a.email||'')).join(' ')}});
    render();calAuto();return G.cache[k];
  }).catch(()=>{delete G.busy[k];return null});
}
// Rendez-vous déjà dans Google Agenda (pris par Calendly, ou mis à la main) : on les relie au prospect au lieu d'en créer un 2e
const lundiDe=dIso=>{const m=new Date(dIso+'T00:00:00');m.setDate(m.getDate()-((m.getDay()+6)%7));return m};
const gProches=()=>Promise.all([0,1,2].map(i=>{const m=lundiDe(TODAY);m.setDate(m.getDate()+7*i);return gLoad(m)}));
const gLibres=()=>{const mine=new Set(S.agenda.map(e=>e.gcal).filter(Boolean)),vu=new Set();return Object.values(G.cache).flat().filter(x=>x&&x.h&&x.ext&&(x.cal||x.meet)&&!mine.has(x.id)&&!vu.has(x.id)&&vu.add(x.id))};
const RDV_STOP=new Set(['richard','lgcy','richardlgcy','and','avec','with','minute','minutes','meeting','appel','call','legacy','coaching','rdv','meet','google','decouverte','gmail','hotmail','outlook','yahoo','icloud','live','com','net']);
// qg-v53 : un mot du nom de la réservation doit être un mot entier du prospect (« keran » dans « keranito » oui ;
// « amar » caché dans l'email « mamaradiallo458 » NON : c'est ce qui mettait « Amar » à la place de « Diallo Mamadou »)
// qg-v60 : réponse en 3 niveaux. 0 = pas lui ; 1 = seulement le prénom ou le pseudo (c'est deviner) ;
// 2 = sûr : son nom de famille, ou le squelette de son pseudo (« mat.qgnr29 » = Mathieu Quéguiner, email queguinermathieu…).
// Bug du 18/12 : « Mathieu » (Quéguiner, @mat.qgnr29) mis aussi sur Mathieu Laphilippe juste à cause du prénom.
const RDV_GEN=new Set(['lift','lifts','lifting','lifter','street','streetlift','streetlifting','workout','fitness','muscu','muscle','sport','sports','coach','training','power','strength','calisthenics','cali','officiel','official','athlete','team','life','real','perf','contact','perso']);
const squel=w=>w.replace(/[aeiouy]/g,'');
const nomOk=(p,ev)=>{const K=[p.prenom,p.insta,(p.email||'').split('@')[0]].map(x=>sansAcc(x));
  const P=[...new Set(K.flatMap(x=>[x.replace(/[^a-z0-9]/g,''),...x.split(/[^a-z]+/)]))].filter(x=>x.length>=3&&!RDV_STOP.has(x));
  const mails=String(ev.who||'').match(/[^\s@]+@[^\s@]+/g)||[];
  const W=sansAcc((ev.t||'')+' '+String(ev.who||'').replace(/[^\s@]+@[^\s@]+/g,' ')+' '+mails.map(m=>m.split('@')[0]).join(' ')).split(/[^a-z]+/).filter(w=>w.length>=3&&!RDV_STOP.has(w));
  // le prospect a un vrai prénom (Amar, Christophe…) : il doit être dans le nom de la réservation, sinon ce n'est pas lui
  // (un diminutif suffit : « Mat » pour « Mathieu »)
  const pr=sansAcc(p.prenom||'').trim(),prOk=/^[a-z]{3,}$/.test(pr)&&!RDV_STOP.has(pr);
  if(prOk&&!W.some(w=>w===pr||w.startsWith(pr)||(w.length>=4&&pr.startsWith(w))))return 0;
  // son nom de famille = ce qui reste de son pseudo / de son email une fois le prénom retiré
  const parts=[p.insta,(p.email||'').split('@')[0]].flatMap(x=>sansAcc(x).split(/[^a-z]+/)).filter(x=>x.length>=3&&!RDV_STOP.has(x)&&!RDV_GEN.has(x));
  const nomP=[...new Set(parts.map(x=>{if(prOk&&x!==pr){if(x.startsWith(pr))return x.slice(pr.length);if(x.endsWith(pr))return x.slice(0,-pr.length)}return prOk&&(x===pr||pr.startsWith(x))?'':x}))].filter(x=>x.length>=4&&!RDV_GEN.has(x));
  // le 1er mot du nom tapé sur Calendly, c'est son prénom : il ne compte pas comme nom de famille
  const t0=sansAcc(calNom(ev)).split(/[^a-z]+/).filter(w=>w.length>=3)[0]||'',BL=W.join(' ');
  const fort=nomP.some(x=>(!(t0&&(x===t0||x.startsWith(t0)||t0.startsWith(x)))&&BL.includes(x))||(!/[aeiouy]/.test(x)&&W.some(w=>w.length>x.length&&squel(w).includes(x))));
  if(fort)return 2;
  // la réservation porte un autre nom que le sien (« queguiner » alors que lui, c'est « laphilippe ») : ce n'est pas lui
  const reste=W.flatMap(w=>{let r=w;[pr,...P].filter(x=>x&&x.length>=3).sort((a,b)=>b.length-a.length).forEach(x=>{r=r.split(x).join(' ')});return r.split(' ')}).filter(x=>x.length>=4&&!RDV_GEN.has(x));
  if(nomP.length&&reste.length)return 0;
  return W.some(w=>P.some(x=>x===w||(w.length>=4&&x.startsWith(w))||(w.length>=4&&x.length>w.length+1&&x.endsWith(w))))?1:0};
const mnH=h=>{const [a,b]=String(h||'0:0').split(':').map(Number);return a*60+b};
async function gTrouve(p,dd,hh){
  if(!G.on||!await gTok(true))return null;
  await gLoad(lundiDe(dd));
  const L=gLibres().filter(x=>x.d===dd).map(x=>({x,n:nomOk(p,x),dt:Math.abs(mnH(x.h)-mnH(hh))})).filter(o=>o.n||(o.x.cal&&o.dt<=60));
  L.sort((a,b)=>(b.n-a.n)||(a.dt-b.dt));return L[0]?L[0].x:null;
}
const slotsG=p=>{const L=gLibres().filter(x=>x.d>=TODAY&&diff(x.d)<=14).map(x=>({x,n:nomOk(p,x)})).sort((a,b)=>(b.n-a.n)||(a.x.d+a.x.h).localeCompare(b.x.d+b.x.h)).slice(0,4);
  return L.length?`<p class="sub" style="flex-basis:100%;margin:2px 0 0">Déjà dans ton Google Agenda : touche-le pour le relier (pas de doublon)</p>${L.map(o=>`<button class="btn sm ${o.n?'primary':''}" data-meetg="${esc(o.x.id)}">${fmtJ(o.x.d)} · ${o.x.h} · ${esc(o.x.t.length>34?o.x.t.slice(0,32)+'…':o.x.t)}</button>`).join('')}<p class="sub" style="flex-basis:100%;margin:6px 0 0">Ou un nouveau créneau :</p>`:''};
// Réservé sur Calendly (qg-v51) : les rendez-vous Calendly pas encore reliés, avec le prospect deviné → un clic = R1 calé sur sa fiche
const calNom=ev=>String(ev.t||'').replace(/\s+(and|et|&)\s+richard[\s_]*lgcy.*$/i,'').replace(/^richard[\s_]*lgcy\s+(and|et|&)\s+/i,'').trim()||ev.t;
const calOuverts=()=>S.prospects.filter(p=>!['gagne','perdu'].includes(p.etape));
// Automatique : dès qu'une réservation Calendly apparaît dans Google Agenda, on retrouve le prospect (email, sinon nom) et sa fiche passe en « R1 calé »
// Si personne ou plusieurs prospects correspondent, ou si c'est le nom d'un athlète : on ne touche à rien (le rendez-vous reste juste dans l'agenda)
// qg-v60 : un prénom seul, c'est deviner. On relie tout seul seulement si : même email ; ou son nom de famille / le squelette
// de son pseudo est dans la réservation (un seul prospect) ; ou, avec juste le prénom, s'il est le SEUL à correspondre ET qu'un
// rendez-vous lui a été proposé (R1/R2 proposé, calé, ou R1 fait). Sinon le rendez-vous reste dans l'agenda, à relier d'un clic.
const CAL_ATT=['r1p','r1','r1f','r2p','r2c'];
const calQui=ev=>{
  const mails=String(ev.who||'').toLowerCase().match(/[\w.+-]+@[\w.-]+/g)||[],L=calOuverts();
  const parMail=L.filter(p=>p.email&&mails.includes(String(p.email).toLowerCase().trim()));if(parMail.length===1)return parMail[0];
  const sc=L.map(p=>({p,n:nomOk(p,ev)})).filter(o=>o.n);if(!sc.length)return null;
  if(S.athletes.some(a=>nomOk({prenom:a.prenom},ev)))return null;
  const forts=sc.filter(o=>o.n===2);if(forts.length)return forts.length===1?forts[0].p:null;
  return sc.length===1&&CAL_ATT.includes(sc[0].p.etape)?sc[0].p:null;
};
// qg-v60 : une réservation ne peut aller qu'à UNE fiche. Le 18/12, relier Mat à la main pendant que l'automatique vérifiait
// a mis le même R1 sur 2 fiches. Celui qui prend le rendez-vous le premier le garde (20 s le temps d'enregistrer, puis l'agenda fait foi).
const CAL_PRIS=new Map();
const calPris=(id,pid)=>{const c=CAL_PRIS.get(id);return !!c&&c.pid!==pid&&(Date.now()-c.t<20000||S.agenda.some(e=>e.gcal===id&&e.pid===c.pid))};
const CAL_VU=new Set();let calBusy=false;
async function calAuto(){
  if(calBusy||!G.on)return;calBusy=true;
  // liste des réservations encore valables prise AVANT de commencer (la liste Google est vidée dès qu'on y supprime un doublon)
  const viv=new Set(Object.values(G.cache).flat().filter(x=>x&&x.ext).map(x=>x.id));
  try{for(const ge of gLibres().filter(x=>x.cal&&!CAL_VU.has(x.id)&&diff(x.d)>=0&&diff(x.d)<=21)){
    CAL_VU.add(ge.id);if(calPris(ge.id,''))continue;const p=calQui(ge);if(!p)continue;
    const r=await T('agenda').select('id').eq('gcal_id',ge.id);if(r&&r.data&&r.data.length)continue;   // déjà relié depuis un autre écran
    if(calPris(ge.id,p.id)||S.agenda.some(e=>e.gcal===ge.id))continue;   // relié à la main pendant qu'on vérifiait : on ne touche à rien
    CAL_PRIS.set(ge.id,{pid:p.id,t:Date.now()});
    await calRelier(ge,p,true,viv);
  }}catch(err){console.error(err)}finally{calBusy=false}
}
// un rendez-vous « a eu lieu » dès que son heure de début est passée (même aujourd'hui)
const rdvPasse=e=>{const n=diff(e.d);if(n!==0)return n<0;const t=new Date();return !e.h||mnH(e.h)<=t.getHours()*60+t.getMinutes()};
async function calRelier(ge,p,auto,viv){
  const rdv=S.agenda.filter(e=>e.pid===p.id&&e.k==='meet'&&e.gcal!==ge.id);
  // R1 déjà passé mais pas encore marqué « R1 fait » : une nouvelle réservation, c'est le R2
  if(p.etape==='r1'){const r1=rdv.filter(e=>String(e.t||'').startsWith('R1')).sort((a,b)=>(b.d+b.h).localeCompare(a.d+a.h))[0];
    if(r1&&rdvPasse(r1)){await upd('prospects',p.id,{etape:'r1f',chance:BASE.r1f,action:NEXT.r1f,next_date:TODAY},p);await addNote(p,`« ${etapeT('r1')} » → « ${etapeT('r1f')} »`)}}
  // il avait déjà ce rendez-vous (même R1 ou R2), pas encore passé, mis à la main ou changé d'heure sur Calendly : on le remplace au lieu d'en avoir deux
  // (un rendez-vous déjà passé n'est jamais déplacé ; une autre réservation Calendly encore valable non plus)
  const R=quelR(p).toUpperCase(),vivant=id=>(viv||new Set(Object.values(G.cache).flat().filter(x=>x&&x.ext).map(x=>x.id))).has(id);
  const futurs=rdv.filter(e=>!rdvPasse(e)&&String(e.t||'').startsWith(R));
  if(futurs.some(e=>e.gcal&&vivant(e.gcal)))return;   // il a déjà une autre réservation Calendly valable pour ce rendez-vous : on ne touche à rien
  const old=futurs.sort((a,b)=>(a.d+a.h).localeCompare(b.d+b.h))[0];
  if(!old){await calerMeet(p,ge.d,ge.h,ge,auto);return}
  if(old.gcal&&old.gcal!==ge.id)await gDel(old.gcal);
  const fin=ge.e&&ge.e>ge.h?ge.e:plus(ge.h,30);
  await upd('agenda',old.id,{date:ge.d,debut:ge.h,fin,gcal_id:ge.id,meet_url:ge.meet||null});Object.assign(old,{d:ge.d,h:ge.h,e:fin,gcal:ge.id,meet:ge.meet||null});
  const k=R==='R1'?'r1':'r2c',from=p.etape;
  await upd('prospects',p.id,from!==k?{etape:k,chance:BASE[k],action:NEXT[k],next_date:ge.d}:{next_date:ge.d},p);
  if(from!==k)await addNote(p,`« ${etapeT(from)} » → « ${etapeT(k)} »`);
  await addNote(p,`${R} calé ${fmtJ(ge.d)} à ${ge.h} (réservé par Calendly).`);
  render();toast(`${calNom(ge)} a réservé sur Calendly : ${R} de ${p.prenom} déplacé au ${fmtJ(ge.d)} ${ge.h}`);
}
const ggDay=dIso=>{const mine=new Set(S.agenda.map(e=>e.gcal).filter(Boolean)),vu=new Set();return Object.values(G.cache).flat().filter(x=>x&&(x.h?x.d===dIso:dIso>=x.d&&dIso<=(x.df||x.d))&&!mine.has(x.id)&&!(x.rid&&mine.has(x.rid))&&!vu.has(x.id)&&vu.add(x.id)).map(x=>x.h||x.d===dIso?x:{...x,d:dIso,_o:x.d})};
const gBadge=()=>!G.cid?'':!G.on?'<button class="btn sm" data-gconnect>Connecter Google Agenda</button>':gValid()?'<span class="badge plain">Google Agenda relié</span>':'<button class="btn sm" data-gconnect>Reconnecter Google</button>';

// ---------- événements ----------
document.addEventListener('click',async e=>{
  const nf=e.target.closest('[data-f]');if(nf){filtre=nf.dataset.f}
  if(Date.now()-agNoClick<300&&e.target.closest&&e.target.closest('.wg'))return;   // fin d'un glisser ou bulle refermée : pas de 2e action
  const col=e.target.classList&&e.target.classList.contains('wcol')?e.target:null;
  if(col){const m=Math.max(H0*60,Math.floor((H0*60+e.offsetY/HPX*60)/30)*30);bulle(col.dataset.col,hhmm(m),hhmm(Math.min(m+60,H1*60)),false,{left:e.clientX,right:e.clientX,top:e.clientY-20});return}
  const adw=e.target.classList&&e.target.classList.contains('wgad')?e.target:null;
  if(adw){const r=adw.getBoundingClientRect(),i=Math.min(6,Math.max(0,Math.floor((e.clientX-r.left)/r.width*7))),x=new Date(adw.dataset.adw+'T12:00:00');x.setDate(x.getDate()+i);bulle(iso(x),'18:00','19:00',true,{left:e.clientX,right:e.clientX,top:e.clientY});return}
  const t=e.target.closest('button,[data-open]');if(!t)return;
  try{
  if(t.dataset.open){openSheet(t.dataset.open);return}
  if(asClick(t))return;
  if(t.hasAttribute('data-asgo')){AS.texte=($('as-txt')||{}).value||AS.texte;AS.consigne=($('as-cons')||{}).value||AS.consigne;await asRun();return}
  if(t.dataset.asdel!==undefined){AS.imgs.splice(+t.dataset.asdel,1);asRefresh();return}
  if(t.hasAttribute('data-asreset')){Object.assign(AS,{imgs:[],texte:'',consigne:'',res:null,err:''});asRefresh();return}
  if(t.hasAttribute('data-aspaste')){let ok=false;try{if(navigator.clipboard&&navigator.clipboard.read){const items=await navigator.clipboard.read();const fs=[];for(const it of items){const ty=it.types.find(x=>x.startsWith('image/'));if(ty){const b=await it.getType(ty);fs.push(new File([b],'capture',{type:ty}))}}ok=await asAdd(fs)}}catch(_){}if(!ok)toast('Pas d\'image copiée : utilise « Choisir une capture »');return}
  if(t.dataset.asnote!==undefined){const {p}=asSel();if(!p)return;await addNote(p,'DM envoyé : '+asMsg(t.dataset.asnote));t.textContent='Noté ✓';t.disabled=true;toast('Noté dans la fiche de '+prenom(p.prenom));return}
  if(t.dataset.asfor!==undefined){AS.sel='p:'+t.dataset.asfor;AS.res=null;AS.err='';closeSheet();if(route==='prospection')render();else location.hash='#prospection';setTimeout(()=>{const a=$('as');a&&a.scrollIntoView({block:'start'})},80);return}
  if(t.hasAttribute('data-add')){openAdd();return}
  if(t.hasAttribute('data-close')){closeSheet();return}
  if(t.hasAttribute('data-logout')){await SB.auth.signOut();location.reload();return}
  if(t.dataset.filtre){filtre=t.dataset.filtre;crmVue='liste';render();return}
  if(t.dataset.copy!==undefined){navigator.clipboard&&navigator.clipboard.writeText(t.dataset.copy).then(()=>toast('Copié'),()=>toast('Sélectionne le texte pour le copier'));return}
  if(t.dataset.ig!==undefined){const x=S.ig.find(y=>y.id===t.dataset.ig);const fait=!x.fait;await upd('ig_comptes',x.id,{fait,fait_le:fait?TODAY:null,msg:fait?((envDe(x)&&envDe(x).v)||x.msg||choisirMsg(x)):null},x);const nb=Math.max(0,dmToday()+(fait?1:-1));await q(T('dm_jours').upsert({jour:TODAY,nb}));S.dm[TODAY]=nb;render();toast(fait?`@${x.handle} contacté · ${nb}/${OBJ_DM()}`:'Annulé');return}
  if(t.dataset.rlplay!==undefined){lireReel(t.dataset.rlplay);return}
  if(t.dataset.rlvue){if(t.dataset.rlvue!==RL.vue){RL.vue=localStorage.qgRlV=t.dataset.rlvue;render()}return}
  if(t.dataset.rlfil){if(t.dataset.rlfil!==RL.filtre)rlChoisir(t.dataset.rlfil);return}
  if(t.dataset.rltri){if(t.dataset.rltri!==RL.tri)rlChoisir(null,t.dataset.rltri);return}
  if(t.hasAttribute('data-rlplus')){RL.err=false;rlMajFin();rlCharger();return}
  if(t.dataset.rlgarde!==undefined||t.dataset.rljet!==undefined){if(t.disabled)return;t.disabled=true;try{await trierReel(t.dataset.rlgarde||t.dataset.rljet,t.dataset.rlgarde!==undefined?'garde':'jete')}catch(_){t.disabled=false;toast('Pas enregistré : vérifie la connexion et réessaie')}return}
  if(t.dataset.igenv!==undefined){const id=t.dataset.igenv,x=S.ig.find(y=>y.id===id);const m={...IGENV()};if(m[id])delete m[id];else{const v=x&&choisirMsg(x);m[id]=v?{d:TODAY,v}:TODAY}await setReg('ig_envoi',m);render();return}
  if(t.dataset.igdel!==undefined){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Retirer ?';t.style.color='var(--red)';return}const id=t.dataset.igdel;const x0=S.ig.find(y=>y.id===id);await del('ig_comptes',id);if(x0&&x0.fait&&x0.fait_le===TODAY){const nb=Math.max(0,dmToday()-1);await q(T('dm_jours').upsert({jour:TODAY,nb}));S.dm[TODAY]=nb}/* un compte coché aujourd'hui puis retiré ne compte plus comme DM envoyé */S.ig=S.ig.filter(y=>y.id!==id);render();toast('Retiré de la liste');return}
  if(t.dataset.rep!==undefined){const x=S.ig.find(y=>y.id===t.dataset.rep);await upd('ig_comptes',x.id,{repondu:!x.repondu},x);render();return}
  if(t.dataset.igprospect!==undefined){const x=S.ig.find(y=>y.id===t.dataset.igprospect);openAdd({prenom:x.handle.split(/[._]/)[0].replace(/^./,c=>c.toUpperCase()),insta:x.handle,source:'ig',igId:x.id,video_slug:IGREEL()[x.id]||null});return}
  if(t.hasAttribute('data-addig')){const RL=reelsPub().slice(0,15);formSheet('Ajouter un compte à contacter',[{k:'h',l:'@ Instagram',req:true,ph:'maxou.streetlift'},{k:'p',l:"D'où il vient",type:'select',opts:['Commentaire','Like','Réponse story','Abonné récent','Abonné d\'un compte SL','Autre'].map(v=>({v,t:v})),v:'Commentaire'}].concat(RL.length?[{k:'r',l:'Sous quel réel (facultatif)',type:'select',v:'',opts:[{v:'',t:'—'}].concat(RL.map(v=>({v:v.slug,t:v.titre})))}]:[]),'Ajouter',async g=>{const chaud=/Commentaire|story/.test(g.p);const r=await ins('ig_comptes',{handle:g.h.replace('@','').trim(),provenance:g.p,chaud,fait:false});S.ig.push(r);if(g.r)await setReg('ig_reel',{...IGREEL(),[r.id]:g.r});closeSheet();render();toast('@'+r.handle+' ajouté à la liste du jour')});return}
  if(t.dataset.fact!==undefined){const v=S.ventes.find(x=>x.id===t.dataset.fact);await upd('ventes',v.id,{facture:true},v);render();toast('Facture marquée envoyée');return}
  if(t.hasAttribute('data-addvente')){const A0=t.dataset.addvente&&S.athletes.find(x=>x.id===t.dataset.addvente);formSheet(A0?'Paiement de '+prenom(A0.prenom):'Noter un paiement',[{k:'prenom',l:'Athlète',req:true,type:'select',v:A0?A0.prenom:undefined,opts:S.athletes.map(a=>({v:a.prenom,t:a.prenom})).concat([{v:'',t:'Autre…'}])},{k:'autre',l:'Ou un autre nom'},{k:'offre',l:'Offre',type:'select',opts:S.offres.map(o=>({v:o.nom,t:o.nom}))},{k:'montant',l:'Montant (€)',type:'number',req:true,v:String(S.offres[0]?.prix||700)},{k:'mode',l:'Mode',type:'select',opts:['virement','lydia','especes','stripe'].map(v=>({v,t:v}))},{k:'date',l:'Date',type:'date',v:TODAY}],'Enregistrer',async g=>{const aa=!g.autre&&S.athletes.find(x=>x.prenom===g.prenom);const r=await ins('ventes',{date:g.date,prenom:g.autre||g.prenom,offre:g.offre,montant:+g.montant,mode:g.mode,facture:false,prospect_id:aa&&aa.prospect_id||null});S.ventes.unshift(r);closeSheet();render();toast('Paiement noté')});return}
  if(t.hasAttribute('data-addath')){formSheet('Ajouter un athlète',[{k:'prenom',l:'Prénom et nom',req:true},{k:'offre',l:'Offre',type:'select',opts:S.offres.map(o=>({v:o.id,t:o.nom+' · '+eur(o.prix)}))},{k:'debut',l:'Début',type:'date',v:TODAY}],'Ajouter',async g=>{const o=S.offres.find(x=>x.id===g.offre)||{nom:'',prix:0,jours:91};const r=await ins('athletes',{prenom:g.prenom,offre:o.nom,prix:o.prix,debut:g.debut,fin:iso(new Date(new Date(g.debut+'T12:00:00').getTime()+(o.jours||91)*DAY))});S.athletes.push(r);closeSheet();render();toast('Athlète ajouté')});return}
  if(t.hasAttribute('data-oscode')){formSheet('Relier LEGACY OS',[{k:'c',l:'Ton code coach LEGACY OS',req:true,type:'password',ph:'celui que tu tapes dans l’appli séances'}],'Relier',async g=>{OS.code=g.c.toUpperCase();OS.src='qg';OS.t=0;try{localStorage.setItem('qg_os_code',OS.code)}catch(_){}closeSheet();toast('Lecture de LEGACY OS…');await osSync(true);if(OS.err&&!OS.t){toast('LEGACY OS : '+OS.err);try{localStorage.removeItem('qg_os_code')}catch(_){}OS.code=''}else toast('LEGACY OS relié');render()},'<p class="sub" style="margin:4px 0 0">Gardé seulement sur cet appareil.</p>');return}
  if(t.hasAttribute('data-ossync')){await osSync(true);toast(OS.err?'LEGACY OS : '+OS.err:'Dernières séances à jour');return}
  if(t.dataset.osmasque!==undefined){const p=t.dataset.osmasque;await setReg('os_caches',[...new Set([...(S.reg.os_caches||[]),p])]);render();toast(p+' masqué');return}
  if(t.dataset.osrelier!==undefined){const p=t.dataset.osrelier;formSheet(p+' dans LEGACY OS, c\'est…',[{k:'a',l:'Athlète du QG',type:'select',opts:S.athletes.map(a=>({v:a.id,t:a.prenom}))}],'Relier',async g=>{const a=S.athletes.find(x=>x.id===g.a);if(!a)return;await setReg('os_liens',{...osLiens(),[a.id]:p});closeSheet();render();toast(prenom(a.prenom)+' relié à « '+p+' »');await osSync(true)});return}
  if(t.dataset.oslink!==undefined){const a=S.athletes.find(x=>x.id===t.dataset.oslink);const o=osDe(a);formSheet('Relier '+prenom(a.prenom)+' à LEGACY OS',[{k:'p',l:'Athlète dans LEGACY OS',type:'select',v:o?o.prenom:'',opts:[{v:'',t:'Pas dans LEGACY OS'}].concat((OS.liste||[]).map(x=>({v:x.prenom,t:x.prenom})))}],'Enregistrer',async g=>{await setReg('os_liens',{...osLiens(),[a.id]:g.p});closeSheet();render();if(g.p){toast('Lecture de sa dernière séance…');await osSync(true)}else toast('Retiré de LEGACY OS')});return}
  if(t.hasAttribute('data-osimportall')){const m=osManquants();t.disabled=true;t.textContent='Ajout…';await osAjouter(m.map(x=>({prenom:x.prenom,os:x.prenom})));toast(m.length+' athlète'+(m.length>1?'s':'')+' ajouté'+(m.length>1?'s':'')+' depuis LEGACY OS');return}
  if(t.dataset.osimport!==undefined){const nm=t.dataset.osimport;formSheet('Ajouter '+nm,[{k:'prenom',l:'Prénom et nom',req:true,v:nm},{k:'offre',l:'Offre',type:'select',v:'',opts:[{v:'',t:'À préciser plus tard'}].concat(S.offres.map(o=>({v:o.id,t:o.nom+' · '+eur(o.prix)})))},{k:'debut',l:'Début de son offre',type:'date',v:''},{k:'fin',l:'Fin (vide = calculée avec l’offre)',type:'date',v:''}],'Ajouter',async g=>{const o=S.offres.find(x=>x.id===g.offre);const fin=g.fin||(o&&g.debut?iso(new Date(new Date(g.debut+'T12:00:00').getTime()+(o.jours||91)*DAY)):null);closeSheet();await osAjouter([{prenom:g.prenom,os:nm,offre:o?o.nom:null,prix:o?o.prix:0,debut:g.debut||null,fin}]);toast(prenom(g.prenom)+' ajouté')});return}
  if(t.dataset.delath!==undefined){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Supprimer ?';t.style.color='var(--red)';return}const id=t.dataset.delath,a=S.athletes.find(x=>x.id===id);await del('athletes',id);S.athletes=S.athletes.filter(x=>x.id!==id);if(Object.prototype.hasOwnProperty.call(osLiens(),id)){const l={...osLiens()};delete l[id];await setReg('os_liens',l)}render();toast((a?prenom(a.prenom):'Athlète')+' supprimé');return}
  if(t.dataset.delvente!==undefined){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Supprimer ?';t.style.color='var(--red)';return}const id=t.dataset.delvente,v=S.ventes.find(x=>x.id===id);await del('ventes',id);S.ventes=S.ventes.filter(x=>x.id!==id);if(v)await annulerRecu(v);render();toast('Paiement supprimé'+(v?' · '+eur(v.montant):''));return}
  if(t.dataset.recu!==undefined){openRecu(t.dataset.recu,t.dataset.mo||MOIS);return}
  if(t.hasAttribute('data-sauvnow')){t.disabled=true;t.textContent='Sauvegarde…';const r=await SB.rpc('faire_sauvegarde');if(r.error){toast('Sauvegarde impossible : '+(r.error.message||'?'));t.disabled=false;t.textContent='Sauvegarder maintenant';return}await sauvLoad();toast('Sauvegarde faite');return}
  if(t.dataset.sauvdl){t.disabled=true;const o=t.textContent;t.textContent='Préparation…';try{const r=await q(T('sauvegardes').select('created_at,donnees').eq('id',t.dataset.sauvdl));const x=r&&r[0];if(!x)throw new Error('introuvable');const b=new Blob([JSON.stringify({sauvegarde_du:x.created_at,tables:x.donnees})],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='qg-sauvegarde-'+x.created_at.slice(0,10)+'.json';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000);toast('Sauvegarde téléchargée')}catch(_){toast('Téléchargement impossible')}t.disabled=false;t.textContent=o;return}
  if(t.dataset.msgtest){const L=MSGS().map(m=>m.id===t.dataset.msgtest?{...m,test:!m.test,cree:!m.test?TODAY:m.cree}:m);await setReg('ig_msgs',L);render();return}
  if(t.hasAttribute('data-msgadd')||t.dataset.msgedit){const m=t.dataset.msgedit?MSGS().find(x=>x.id===t.dataset.msgedit):null;
    formSheet(m?'Modifier le message':'Nouvelle version du 1er message',[
      {k:'nom',l:'Nom (pour le reconnaître)',req:true,v:m?m.nom:'',ph:'A commenté · question sur son objectif'},
      {k:'pour',l:'Pour qui',type:'select',v:m?m.pour:'com',opts:[{v:'com',t:'Ceux qui ont commenté'},{v:'like',t:'Ceux qui ont liké, sans commenter'},{v:'tous',t:'Tout le monde'}]},
      {k:'texte',l:'Le message ({prénom} et {compte} sont remplis tout seuls)',type:'textarea',v:m?m.texte:'',ph:"Yo {prénom} ! J'ai vu ton com sous le réel de @{compte} 🔥 …"},
      {k:'test',l:'En test',type:'select',v:m&&!m.test?'non':'oui',opts:[{v:'oui',t:'Oui : le QG le donne aux comptes cochés'},{v:'non',t:'Non'}]}
    ],'Enregistrer',async g=>{if(!g.texte)return toast('Écris le message');const nv={id:m?m.id:'v'+Date.now().toString(36),nom:g.nom,pour:g.pour,texte:g.texte,test:g.test==='oui',cree:m&&m.texte===g.texte?(m.cree||null):TODAY};
      const L=m?MSGS().map(x=>x.id===m.id?nv:x):[...MSGS(),nv];await setReg('ig_msgs',L);closeSheet();render();toast(m?'Message modifié':'Nouvelle version ajoutée')});return}
  if(t.dataset.athvue){athVue=t.dataset.athvue;try{localStorage.qgAthVue=athVue}catch(_){}render();return}
  if(t.dataset.athinfo!==undefined){const a=S.athletes.find(x=>x.id===t.dataset.athinfo);if(!a)return;const d=athData(a),I=d.I;
    formSheet('Données de '+prenom(a.prenom),[
      {k:'persona',l:'Avatar client',v:I.persona||'',list:PERSONAS(),ph:PERSONAS().slice(0,3).join(', ')+'…'},
      {k:'age',l:'Âge',type:'number',v:I.age||''},
      {k:'ville',l:'Ville',v:I.ville||'',ph:'Lyon'},
      {k:'statut',l:'Statut',type:'select',v:I.statut||'',opts:[{v:'',t:'Automatique ('+(d.enCours?(d.nb>1?'Renouvelé':'En cours'):(d.nb>1?'Renouvelé':'Non renouvelé'))+')'}].concat(STATUTS.map(x=>({v:x,t:x})))},
      {k:'raison',l:"Raison de l'arrêt ou du non-renouvellement",v:I.raison||'',list:['Blessure','Churn financier','Manque de temps','Motivation','Pas satisfait'],ph:'Blessure, churn financier…'},
      {k:'canal',l:"Canal d'origine",type:'select',v:I.canal||'',opts:[{v:'',t:'Automatique ('+(d.canalA||'inconnu')+')'}].concat(CANAUX.map(x=>({v:x,t:x})))},
      {k:'contact',l:'1er contact (vide = automatique)',type:'date',v:I.contact||d.contact||''},
      {k:'closing',l:'Date de closing (vide = 1er paiement)',type:'date',v:I.closing||d.closing||''},
      {k:'objectif',l:'Objectif principal',v:I.objectif||'',ph:d.objectifA||'1re compète de street lifting'},
      {k:'contrat',l:'Contrat',v:I.contrat||'',ph:a.offre||'3 mois + 3 mois'},
      {k:'enc',l:'Encaissé en tout (€) · vide = somme des paiements notés ('+eur(d.encA)+')',type:'number',v:plein(I.enc)?String(I.enc):''},
      {k:'ca',l:'Signé en tout (€) · vide = automatique ('+eur(d.caA)+')',type:'number',v:plein(I.ca)?String(I.ca):''},
      {k:'nb',l:'Nombre de contrats · vide = automatique ('+d.nbA+')',type:'number',v:I.nb||''}
    ],'Enregistrer',async g=>{
      const X={};['persona','ville','statut','raison','canal','objectif','contrat'].forEach(k=>{if(g[k])X[k]=g[k]});
      if(+g.age>0)X.age=+g.age;if(g.enc!=='')X.enc=+String(g.enc).replace(',','.');if(g.ca!=='')X.ca=+String(g.ca).replace(',','.');if(+g.nb>0)X.nb=+g.nb;
      const auto=athData({...a,id:'__auto'});if(g.contact&&g.contact!==auto.contact)X.contact=g.contact;if(g.closing&&g.closing!==auto.closing)X.closing=g.closing;
      const all={...athInfos()};if(Object.keys(X).length)all[a.id]=X;else delete all[a.id];
      await setReg('ath_infos',all);
      if(X.persona&&!PERSONAS().includes(X.persona))await setReg('personas',[...PERSONAS(),X.persona]);
      closeSheet();render();toast('Données de '+prenom(a.prenom)+' enregistrées')});return}
  if(t.dataset.editath!==undefined){const a=S.athletes.find(x=>x.id===t.dataset.editath);const mx=mensuels()[a.id]||{};const op=S.offres.map(o=>({v:o.nom,t:o.nom+' · '+eur(o.prix)}));if(a.offre&&!op.some(o=>o.v===a.offre))op.unshift({v:a.offre,t:a.offre});op.unshift({v:'',t:'Ancienne offre / aucune'});formSheet('Modifier '+prenom(a.prenom),[{k:'prenom',l:'Prénom et nom',req:true,v:a.prenom},{k:'offre',l:'Offre',type:'select',v:a.offre||'',opts:op},{k:'debut',l:'Début',type:'date',v:a.debut||''},{k:'fin',l:'Fin',type:'date',v:a.fin||''},{k:'pl',l:'Paiement en plusieurs fois : montants (€, séparés par des virgules)',v:mx.plan?mx.plan.join(', '):'',ph:'233, 234, 233'},{k:'d0',l:'Mois du 1er paiement',type:'month',v:mx.d0||MOIS},{k:'mm',l:'Ou payé tous les mois sans fin (€ par mois · vide = en une fois)',type:'number',v:mx.plan?'':String(mx.m||'')},{k:'mj',l:'Jour du paiement dans le mois',type:'number',v:String(mx.j||1)},{k:'m2',l:'Le montant change ? Nouveau montant par mois',type:'number',v:String(mx.m2||'')},{k:'d2',l:'À partir du mois de',type:'month',v:mx.d2||''}],'Enregistrer',async g=>{const patch={prenom:g.prenom,offre:g.offre||null,debut:g.debut||null,fin:g.fin||null};const o=S.offres.find(x=>x.nom===g.offre);if(o&&g.offre!==a.offre)patch.prix=o.prix;await upd('athletes',a.id,patch,a);const M={...mensuels()};const pl=lireMontants(g.pl);if(pl.length)M[a.id]={m:pl[0],j:Math.min(28,Math.max(1,+g.mj||1)),plan:pl,d0:g.d0||MOIS,mode:mx.mode||'virement',paye:mx.paye||[],...(mx.part?{part:mx.part}:{})};else if(+g.mm>0)M[a.id]={...mx,plan:undefined,d0:undefined,m:+g.mm,j:Math.min(28,Math.max(1,+g.mj||1)),m2:+g.m2>0?+g.m2:null,d2:+g.m2>0&&g.d2?g.d2:null};else delete M[a.id];if(JSON.stringify(M)!==JSON.stringify(mensuels()))await setReg('mensuels',M);closeSheet();render();toast('Athlète modifié')});return}
  if(t.dataset.seance!==undefined){const a=S.athletes.find(x=>x.id===t.dataset.seance);await upd('athletes',a.id,{derniere_seance:TODAY},a);render();toast('Séance notée');return}
  if(t.dataset.renew!==undefined){const a=S.athletes.find(x=>x.id===t.dataset.renew);const o0=S.offres.find(x=>x.nom===a.offre)||S.offres[0]||{};formSheet('Renouveler '+prenom(a.prenom),[{k:'of',l:'Offre',type:'select',v:o0.id,opts:S.offres.map(o=>({v:o.id,t:o.nom+' · '+eur(o.prix)}))},{k:'prix',l:'Prix (€, en une fois)',type:'number',req:true,v:String(o0.prix||a.prix||'')},{k:'tel',l:'Son WhatsApp',type:'tel',v:athTel(a)}],'Créer le lien et l\'envoyer',async g=>{
    const o=S.offres.find(x=>x.id===g.of)||o0,prix=+g.prix||o.prix;const b=sheet.querySelector('[form=gform]');b.disabled=true;b.textContent='Création…';
    try{const url=payUrl(o.lien_stripe&&prix===o.prix?o.lien_stripe:(await mkLien((o.nom||'Coaching')+' · renouvellement · '+prenom(a.prenom),prix)).url,'r_'+a.id);
      if(g.tel&&g.tel!==athTel(a))await setReg('ath_tel',{...(S.reg.ath_tel||{}),[a.id]:g.tel});
      await setReg('renouv',{...RENOUV(),[a.id]:{offre:o.nom,prix,jours:o.jours||91,le:TODAY,url}});
      const m=`${prenom(a.prenom)}, on continue ensemble ? Voici le lien pour renouveler ton ${o.nom} (${eur(prix)}, en une fois) : ${url}`;
      if(g.tel)window.open(wa(g.tel,m),'_blank','noopener');else navigator.clipboard&&navigator.clipboard.writeText(m).catch(()=>{});
      closeSheet();render();toast(g.tel?'Lien créé · WhatsApp ouvert':'Lien créé et copié')}catch(err){b.disabled=false;b.textContent='Créer le lien et l\'envoyer';toast(err.message)}});return}
  if(t.dataset.renrecu!==undefined){const a=S.athletes.find(x=>x.id===t.dataset.renrecu),rn=RENOUV()[a.id];if(!rn)return;if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Confirmer : payé ?';return}t.disabled=true;await renouvele(a,rn,'stripe');return}
  if(t.dataset.renann!==undefined){const R={...RENOUV()};delete R[t.dataset.renann];await setReg('renouv',R);render();toast('Renouvellement annulé');return}
  if(t.dataset.athwa!==undefined){const a=S.athletes.find(x=>x.id===t.dataset.athwa);const tel=athTel(a);if(tel){window.open(wa(tel,athMsg(a)),'_blank','noopener');return}formSheet('WhatsApp de '+prenom(a.prenom),[{k:'tel',l:'Son numéro (gardé pour la prochaine fois)',type:'tel',req:true}],'Ouvrir WhatsApp',async g=>{await setReg('ath_tel',{...(S.reg.ath_tel||{}),[a.id]:g.tel});closeSheet();window.open(wa(g.tel,athMsg(a)),'_blank','noopener')});return}
  if(t.dataset.addlien){const v=S.videos.find(x=>x.slug===t.dataset.addlien);formSheet('Nouveau lien · '+v.titre,[{k:'nom',l:'Nom du lien',req:true,v:'WhatsApp'},{k:'type',l:'Il envoie vers',type:'select',opts:[{v:'wa',t:'Mon WhatsApp (message déjà écrit)'},{v:'url',t:'Un autre lien'}],v:'wa'},{k:'tel',l:'Mon numéro WhatsApp (si WhatsApp)',type:'tel',v:S.reg.wa_num||''},{k:'msg',l:'Message déjà écrit (si WhatsApp)',v:`Salut ! Je viens de ta vidéo « ${v.titre} »`},{k:'url',l:'Adresse (si autre lien)',type:'url',ph:'https://…'}],'Créer le lien',async g=>{
    let cible;if(g.type==='wa'){if(!g.tel){toast('Mets ton numéro WhatsApp');return}cible=wa(g.tel,g.msg);if(g.tel!==S.reg.wa_num)await setReg('wa_num',g.tel)}else{if(!/^https:\/\//.test(g.url)){toast('L\'adresse doit commencer par https://');return}cible=g.url}
    const base=(v.slug+'-'+g.nom.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')).slice(0,36).replace(/-+$/,'');let slug=base,n=2;while(S.liens.some(l=>l.slug===slug)||S.videos.some(x=>x.slug===slug))slug=base+'-'+n++;
    const r=await ins('liens',{slug,video_slug:v.slug,nom:g.nom,cible});S.liens.push(r);closeSheet();render();navigator.clipboard&&navigator.clipboard.writeText(`${C.site}/go/${slug}`).catch(()=>{});toast(`Lien /go/${slug} créé et copié`)});return}
  if(t.dataset.dellien){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Supprimer ?';t.style.color='var(--red)';return}const sl=t.dataset.dellien;await q(T('liens').delete().eq('slug',sl));S.liens=S.liens.filter(l=>l.slug!==sl);render();toast('Lien supprimé');return}
  if(t.hasAttribute('data-newvideo')){openIdee();return}
  if(t.dataset.sem){SEM=Math.min(0,SEM+(+t.dataset.sem));render();return}
  if(t.hasAttribute('data-micidee')){dicter($('g-titre'));return}
  if(t.dataset.vstep){const v=S.videos.find(x=>x.slug===t.dataset.vstep);const st=Math.min(4,v.statut+1);await q(T('videos').update({statut:st,publiee_le:st===4?TODAY:v.publiee_le}).eq('slug',v.slug));v.statut=st;if(st===4)v.publiee_le=TODAY;render();if(st===4&&!isReel(v)){openYtUrl(v);toast(`Publiée · lien lead magnet : ${C.site}/go/${v.slug}/lm`)}else toast(st===4?`« ${v.titre} » publié`:`${v.titre} → ${STEPS[st-1]}`);return}
  if(t.dataset.delvideo){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Supprimer ?';t.style.color='var(--red)';return}const sl=t.dataset.delvideo,pv=(S.videos.find(v=>v.slug===sl)||{}).statut===4;await q(T('videos').delete().eq('slug',sl));S.videos=S.videos.filter(v=>v.slug!==sl);S.liens=S.liens.filter(l=>l.video_slug!==sl);render();toast(pv?'Vidéo supprimée':'Idée supprimée');return}
  if(t.dataset.yturl){openYtUrl(S.videos.find(x=>x.slug===t.dataset.yturl));return}
  if(t.hasAttribute('data-ytsync')){ytLoad(true);toast('Lecture des vues…');return}
  if(t.hasAttribute('data-gconnect')){await gConnect();return}
  if(t.hasAttribute('data-notifon')){await notifOn();return}
  if(t.hasAttribute('data-stripeauto')){t.disabled=true;t.textContent='Branchement…';const {data,error}=await SB.functions.invoke('stripe-webhook',{body:{installer:true}});if(error||!data||!data.ok){let m='Pas branché';try{m=(await error.context.json()).error||m}catch(_){}t.disabled=false;t.textContent='Brancher';return toast(m)}S.reg.stripe_whsec={mode:data.mode};render();toast('Paiement automatique branché');return}
  if(t.hasAttribute('data-notiftest')){const {data,error}=await SB.functions.invoke('notif',{body:{test:true}});toast(error||!data||!data.ok?'Notification pas envoyée':'Notification envoyée');return}
  if(t.hasAttribute('data-coachnom')){formSheet('Ton nom sur le contrat',[{k:'n',l:'Prénom et nom',req:true,v:S.reg.coach_nom||''}],'Enregistrer',async g=>{await setReg('coach_nom',g.n);closeSheet();render();toast('Nom enregistré')});return}
  if(t.hasAttribute('data-contratmod')){formSheet('Modèle de contrat',[{k:'m',l:'Texte · {coach} {athlete} {date} {offre} {objectif} {services} {jours} {prix} se remplissent tout seuls',type:'textarea',req:true,v:S.reg.contrat_modele||CONTRAT_DEF}],'Enregistrer',async g=>{await setReg('contrat_modele',g.m);closeSheet();render();toast('Contrat enregistré')});const ta=$('g-m');if(ta)ta.rows=22;return}
  if(t.hasAttribute('data-gout')){gOut();return}
  if(t.dataset.wk!==undefined){wk=t.dataset.wk==='0'?0:wk+(+t.dataset.wk);if(t.dataset.wk==='0')selDay=TODAY;render();return}
  if(t.dataset.day){selDay=t.dataset.day;render();return}
  if(t.dataset.agmode){agMode=t.dataset.agmode;try{localStorage.setItem('qg_agmode',agMode)}catch(_){}if(agMode==='mois')mo=Math.round((new Date(monday(wk).getTime()+3*DAY).getFullYear()-T0.getFullYear())*12+new Date(monday(wk).getTime()+3*DAY).getMonth()-T0.getMonth());render();return}
  if(t.dataset.mo!==undefined){mo=t.dataset.mo==='0'?0:mo+(+t.dataset.mo);render();return}
  if(t.dataset.mday){selDay=t.dataset.mday;wk=Math.floor((new Date(selDay+'T12:00:00')-monday(0))/(7*DAY));agMode='semaine';try{localStorage.setItem('qg_agmode',agMode)}catch(_){}render();return}
  if(t.dataset.ev){evPop(t.dataset.ev,t.dataset.od,t);return}
  if(t.hasAttribute('data-popx')){popClose();render();return}
  if(t.dataset.serie){const f=AGSERIE&&AGSERIE[t.dataset.serie];AGSERIE=null;popClose();if(f)await f();return}
  if(t.dataset.evedit){const s0=srcEv(t.dataset.evedit),od=t.dataset.od;if(!s0)return;if(s0.rep){choixSerie('Modifier',()=>openEvent(s0.id,od,'one'),()=>openEvent(s0.id),t.closest('#agpop').getBoundingClientRect());return}openEvent(s0.id);return}
  if(t.dataset.evdup){const s0=srcEv(t.dataset.evdup);if(!s0)return;popClose();openAddEv(t.dataset.od||s0.d,s0.h,{dup:true,t:s0.t,k:s0.k,s:s0.s,e:s0.e,jour:!s0.h,df:s0.df&&!s0.rep?s0.df:''});return}
  if(t.dataset.evcopy){copier(t.dataset.evcopy);return}
  if(t.dataset.evdel){const s0=srcEv(t.dataset.evdel),od=t.dataset.od;if(!s0)return;if(s0.rep){choixSerie('Supprimer',async()=>{await serieSauf(s0,od);render();toast(`Retiré le ${fmtJ(od)} · la série continue`)},()=>supprimer(s0),t.closest('#agpop').getBoundingClientRect());return}if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Supprimer ?';return}await supprimer(s0);return}
  if(t.dataset.qbk){qbSel(t.dataset.qbk);if(AGB)AGB.auto=false;return}
  if(t.hasAttribute('data-qbpaste')){const B=AGB;if(B)await coller(B.d,($('qb-h')||{}).value||B.h);return}
  if(t.hasAttribute('data-qbmore')){const B=AGB;if(!B)return;const pre={t:$('qb-t').value,k:B.k,jour:$('qb-j').checked,e:($('qb-e')||{}).value||B.e,rep:$('qb-r').value};const h=($('qb-h')||{}).value||B.h;popClose();openAddEv(B.d,h,pre);return}
  if(t.hasAttribute('data-colljour')){await coller(selDay||TODAY,'');return}
  if(t.hasAttribute('data-clipx')){AGCLIP=null;render();return}
  if(t.dataset.agcat){const k=t.dataset.agcat;agOff.has(k)?agOff.delete(k):agOff.add(k);try{localStorage.setItem('qg_agoff',JSON.stringify([...agOff]))}catch(_){}render();return}
  if(t.hasAttribute('data-agcats')){AGCATS=CATS().map(c=>({...c}));catsSheet();return}
  if(t.dataset.catc){catsLire();const [i,c]=t.dataset.catc.split('|');AGCATS[+i].c=c;catsSheet();return}
  if(t.dataset.catdel!==undefined){catsLire();AGCATS.splice(+t.dataset.catdel,1);catsSheet();return}
  if(t.hasAttribute('data-catadd')){catsLire();AGCATS.push({id:'c'+Date.now().toString(36),n:'Nouvelle catégorie',c:PAL.find(p=>!AGCATS.some(c=>c.c===p))||PAL[AGCATS.length%PAL.length]});catsSheet();const L=document.querySelectorAll('[data-catn]');const x=L[L.length-1];if(x){x.focus();x.select()}return}
  if(t.hasAttribute('data-catok')){catsLire();await setReg('ag_cats',AGCATS.map(c=>({id:c.id,n:c.n,c:c.c})));AGCATS=null;closeSheet();render();toast('Catégories enregistrées');return}
  if(t.hasAttribute('data-cpsem')){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Recopier sur la semaine suivante ?';t.style.color='var(--red)';return}t.disabled=true;await copierSemaine();return}
  if(t.dataset.delev){const id=t.dataset.delev;const ev=S.agenda.find(x=>x.id===id);const gx=ev&&ev.gcal?await gDel(ev.gcal):'';await del('agenda',id);S.agenda=S.agenda.filter(x=>x.id!==id);closeSheet();render();toast(gx==='ext'?'Retiré du QG · il reste dans ton Google Agenda':'Supprimé');return}
  if(t.dataset.acc){const [dd,k]=t.dataset.acc.split('|');const pl=PLAGES().find(x=>x.kind===k);await addEvent({d:dd,h:pl.h,e:pl.e,t:pl.t,s:pl.s,k:'task',kind:k,auto:true});render();toast("Ajouté à l'agenda");return}
  if(t.hasAttribute('data-accall')){const mon=monday(wk);let c=0;for(let i=0;i<7;i++){const x=new Date(mon);x.setDate(mon.getDate()+i);const di=iso(x);for(const pl of propos(di)){await addEvent({d:di,h:pl.h,e:pl.e,t:pl.t,s:pl.s,k:'task',kind:pl.kind,auto:true});c++}}render();toast(`${c} plages ajoutées`);return}
  if(t.hasAttribute('data-dictee')){openDictee();return}
  if(t.hasAttribute('data-addev')){openAddEv(selDay||TODAY,'18:00');return}
  if(t.hasAttribute('data-clrauto')){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Retirer les plages de la semaine ?';t.style.color='var(--red)';return}const mon=monday(wk),fin=new Date(mon);fin.setDate(mon.getDate()+7);const a=iso(mon),b=iso(fin);const ids=S.agenda.filter(e=>e.auto&&e.d>=a&&e.d<b).map(e=>e.id);for(const id of ids)await del('agenda',id);S.agenda=S.agenda.filter(e=>!ids.includes(e.id));render();toast(`${ids.length} plage${ids.length>1?'s':''} retirée${ids.length>1?'s':''}`);return}
  if(t.hasAttribute('data-mic')){dicter($('dict-in'),previewDictee);return}
  if(t.hasAttribute('data-dictadd')){if(!dict||!dict.length)return;t.disabled=true;for(const x of dict)await addEvent({d:x.date,h:x.h,e:x.e,t:x.t,s:x.k==='perso'?'':'Dicté',k:x.k});const f=dict[0];selDay=f.date;wk=Math.floor((new Date(f.date+'T12:00:00')-monday(0))/(7*DAY));closeSheet();if(route!=='agenda')location.hash='agenda';else render();toast(dict.length>1?`${dict.length} ajouts à l'agenda`:`« ${f.t} » ajouté à l'agenda`);return}
  if(t.hasAttribute('data-pclose')){closePresent();return}
  if(t.hasAttribute('data-setpass')){formSheet('Définir un mot de passe',[{k:'p1',l:'Nouveau mot de passe (8 caractères minimum)',type:'password',req:true},{k:'p2',l:'Encore une fois',type:'password',req:true}],'Enregistrer',async g=>{if(g.p1.length<8)return toast('8 caractères minimum');if(g.p1!==g.p2)return toast('Les deux ne sont pas identiques');const {error}=await SB.auth.updateUser({password:g.p1});if(error)return toast('Refusé : '+error.message);closeSheet();toast('Mot de passe enregistré')});return}
  if(t.dataset.dm){await setReg('objectif_dm',Math.max(5,OBJ_DM()+(+t.dataset.dm)));render();return}
  if(t.dataset.obj){await setReg('objectif_mois',Math.max(500,OBJ()+(+t.dataset.obj)));render();return}
  if(t.dataset.plage!==undefined){const i=+t.dataset.plage,pl=[...(S.reg.plages||[])];const p0=pl[i];formSheet('Plage · '+p0.kind,[{k:'t',l:'Nom',v:p0.t},{k:'h',l:'Début',type:'time',v:p0.h},{k:'e',l:'Fin',type:'time',v:p0.e}],'Enregistrer',async g=>{pl[i]={...p0,t:g.t,h:g.h,e:g.e};await setReg('plages',pl);closeSheet();render();toast('Plage modifiée')});return}
  if(t.hasAttribute('data-addoffre')){formSheet('Nouvelle offre',[{k:'nom',l:'Nom',req:true,ph:'Coaching 3 mois'},{k:'prix',l:'Prix (€, en une fois)',type:'number',req:true},{k:'jours',l:'Durée (jours)',type:'number',v:'91'},{k:'lien',l:'Lien de paiement Stripe',type:'url',ph:'https://buy.stripe.com/…'}],'Ajouter',async g=>{const r=await ins('offres',{nom:g.nom,prix:+g.prix,jours:+g.jours||91,ordre:S.offres.length+1,lien_stripe:g.lien||null});S.offres.push(r);closeSheet();render();toast('Offre ajoutée')});return}
  if(t.dataset.editoffre){const o=S.offres.find(x=>x.id===t.dataset.editoffre);formSheet('Modifier l\'offre',[{k:'nom',l:'Nom',req:true,v:o.nom},{k:'prix',l:'Prix (€)',type:'number',req:true,v:String(o.prix)},{k:'jours',l:'Durée (jours)',type:'number',v:String(o.jours)},{k:'lien',l:'Lien de paiement Stripe',type:'url',ph:'https://buy.stripe.com/…',v:o.lien_stripe||''}],'Enregistrer',async g=>{const vieux=o.lien_stripe&&g.lien===o.lien_stripe&&(+g.prix!==o.prix||g.nom!==o.nom);await upd('offres',o.id,{nom:g.nom,prix:+g.prix,jours:+g.jours||91,lien_stripe:vieux?null:(g.lien||null)},o);if(vieux)setTimeout(()=>toast('Prix ou nom changé : recrée le lien Stripe'),2500);closeSheet();render();toast('Offre modifiée')});return}
  if(t.dataset.mklien){const o=S.offres.find(x=>x.id===t.dataset.mklien);t.disabled=true;t.textContent='Création…';try{const r=await mkLien(o.nom,o.prix);await upd('offres',o.id,{lien_stripe:r.url},o);render();toast(r.test?'Lien Stripe créé (mode test)':'Lien Stripe créé')}catch(err){t.disabled=false;t.textContent='Créer le lien Stripe';toast(err.message)}return}
  if(t.dataset.deloffre){const id=t.dataset.deloffre;await del('offres',id);S.offres=S.offres.filter(x=>x.id!==id);render();toast('Offre supprimée');return}
  if(t.hasAttribute('data-addtr')){openTransfo();return}
  if(t.dataset.deltr){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Supprimer ?';t.style.color='var(--red)';return}await trSave((await trLoad()).filter(x=>x.id!==t.dataset.deltr));render();toast('Transfo supprimée');return}
  if(t.hasAttribute('data-addsvc')){formSheet('Nouveau service',[{k:'s',l:'Service',req:true,ph:'Analyse vidéo de chaque PR'}],'Ajouter',async g=>{await setReg('services',[...SERVICES(),g.s]);closeSheet();render();toast('Service ajouté')});return}
  if(t.dataset.delsvc!==undefined){if(!t.dataset.sure){t.dataset.sure='1';t.textContent='Supprimer ?';t.style.color='var(--red)';return}const i=+t.dataset.delsvc;await setReg('services',SERVICES().filter((_,k)=>k!==i));for(const p of S.prospects){const a=(p.services||[]).map(Number);if(!a.some(x=>x>=i))continue;await upd('prospects',p.id,{services:a.filter(x=>x!==i).map(x=>x>i?x-1:x)},p)}render();return}
  if(t.hasAttribute('data-addscript')){formSheet('Nouveau message type',[{k:'titre',l:'Titre',req:true},{k:'texte',l:'Texte ({prénom}, {vidéo})',type:'textarea',req:true}],'Ajouter',async g=>{const r=await ins('messages_types',{titre:g.titre,texte:g.texte,ordre:S.scripts.length+1});S.scripts.push(r);closeSheet();render();toast('Message ajouté')});return}
  if(t.dataset.editscript){const s=S.scripts.find(x=>x.id===t.dataset.editscript);formSheet('Modifier le message',[{k:'titre',l:'Titre',req:true,v:s.titre},{k:'texte',l:'Texte',type:'textarea',req:true,v:s.texte}],'Enregistrer',async g=>{await upd('messages_types',s.id,{titre:g.titre,texte:g.texte},s);closeSheet();render();toast('Message modifié')});return}
  if(t.dataset.delscript){const id=t.dataset.delscript;await del('messages_types',id);S.scripts=S.scripts.filter(x=>x.id!==id);render();return}
  if(t.dataset.cfait){const x=S.prospects.find(y=>y.id===t.dataset.cfait);if(x)await rdvFait(x);return}
  if(t.dataset.clapin){const x=S.prospects.find(y=>y.id===t.dataset.clapin);if(x)await lapin(x);return}
  if(t.dataset.per){crmPer=t.dataset.per;perOff=0;try{localStorage.qgCrmPer=crmPer}catch(_){}render();return}
  if(t.dataset.percmp){perCmp=t.dataset.percmp;try{localStorage.qgPerCmp=perCmp}catch(_){}render();return}
  if(t.dataset.peroff!==undefined){const v=+t.dataset.peroff;perOff=v===0?0:Math.min(0,perOff+v);render();return}
  if(t.dataset.cvue){crmVue=t.dataset.cvue;try{localStorage.qgCrmVue=crmVue}catch(_){}render();return}
  if(t.dataset.cetape){crmVue='liste';filtre=t.dataset.cetape;render();window.scrollTo(0,0);return}
  // ---- actions sur la fiche ouverte ----
  const p=P();if(!p)return;
  if(t.hasAttribute('data-nonsigne')){openNonSigne(p);return}
  if(t.hasAttribute('data-rdvfait')){await rdvFait(p);return}
  if(t.hasAttribute('data-lapin')){await lapin(p);return}
  if(t.dataset.move==='contacte'&&!p.lm_envoye&&p.source!=='prepa'){await lmSent(p);return}
  if(t.dataset.move==='gagne'){openSigne(p);return}
  if(t.dataset.move){await moveTo(p,t.dataset.move);return}
  if(t.hasAttribute('data-back')){await moveBack(p);return}
  if(t.hasAttribute('data-perdu')){openPerdu(p);return}
  if(t.hasAttribute('data-cote')){openNonSigne(p,1);return}
  if(t.hasAttribute('data-suivi')){openSuivi(p);return}
  if(t.hasAttribute('data-reprise')){await reprise(p);return}
  if(t.dataset.raison){await moveTo(p,'perdu',null,t.dataset.raison);return}
  if(t.hasAttribute('data-paid')){if(t.dataset.sure){await addNote(p,'Paiement Stripe reçu.');await moveTo(p,'gagne','stripe')}else{t.dataset.sure='1';t.textContent='Confirmer : payé ?';t.style.color='var(--green)'}return}
  if(t.hasAttribute('data-paysur')){const o=offreOf(p);formSheet('Lien de paiement sur mesure',[{k:'nom',l:'Intitulé',req:true,v:o.nom+' · '+prenom(p.prenom)},{k:'prix',l:'Prix (€, en une fois)',type:'number',req:true,v:String(p.montant||o.prix)}],'Créer et envoyer',async g=>{const b=sheet.querySelector('[form=gform]');b.disabled=true;b.textContent='Création…';try{const r=await mkLien(g.nom,+g.prix);await upd('prospects',p.id,{montant:+g.prix},p);const m=payMsg(p,g.nom,+g.prix,payUrl(r.url,'p_'+p.id));if(p.tel)window.open(wa(p.tel,m),'_blank','noopener');else navigator.clipboard&&navigator.clipboard.writeText(m).catch(()=>{});await addNote(p,`Lien Stripe sur mesure envoyé : ${g.nom} · ${eur(+g.prix)} · ${r.url}`);render();openSheet(p.id);toast(p.tel?'Lien créé · WhatsApp ouvert':'Lien créé et copié')}catch(err){b.disabled=false;b.textContent='Créer et envoyer';toast(err.message)}});return}
  if(t.hasAttribute('data-paylink')){const o=offreOf(p),f1={nom:p.offre||o.nom,prix:+(p.montant||o.prix)},o2=offre2De(p);if(!o2){await envoyerLien(p,f1,t);return}
    // 2 formules : le coach choisit celle décidée avec le prospect, un seul lien part
    showSheet(`<div class="sh"><div class="avb">${ini(p.prenom)}</div><div><h3>Lien de paiement · ${esc(prenom(p.prenom))}</h3><span class="sub" style="color:var(--muted);font-size:12px">quelle formule avez-vous choisie ?</span></div>${X}</div>
  <div class="sb"><div class="lines" style="padding-top:10px">${[f1,{nom:o2.nom,prix:+o2.prix}].map((f,i)=>`<button class="line raison" data-payf="${i+1}"><span class="l">${esc(f.nom)}</span><span class="r num">${eur(f.prix)} ›</span></button>`).join('')}</div></div>
  <div class="sf"><button class="btn" data-open="${p.id}">Annuler</button></div>`);return}
  if(t.dataset.payf){const o=offreOf(p),f1={nom:p.offre||o.nom,prix:+(p.montant||o.prix)},o2=offre2De(p);let f=f1;
    if(t.dataset.payf==='2'&&o2){f={nom:o2.nom,prix:+o2.prix};await upd('prospects',p.id,{offre:f.nom,montant:f.prix},p);await setReg('offre2',{...(S.reg.offre2||{}),[p.id]:{nom:f1.nom,prix:f1.prix,jours:(S.offres.find(x=>x.nom===f1.nom)||{}).jours||91}});await addNote(p,`Formule choisie : ${f.nom} · ${eur(f.prix)}.`)}
    sheet.querySelectorAll('[data-payf]').forEach(b=>b.disabled=true);t.querySelector('.r').textContent='Préparation…';await envoyerLien(p,f,null);return}
  if(t.hasAttribute('data-edit')){openEdit(p);return}
  if(t.hasAttribute('data-delprospect')){if(t.dataset.sure){await del('prospects',p.id);S.prospects=S.prospects.filter(x=>x.id!==p.id);closeSheet();render();toast('Prospect supprimé')}else{t.dataset.sure='1';t.textContent='Confirmer la suppression';t.style.color='var(--red)'}return}
  if(t.dataset.push){const nd=iso(d(Math.max(0,diff(p.next_date||TODAY))+(+t.dataset.push)));await upd('prospects',p.id,{next_date:nd},p);await addNote(p,`Relance repoussée au ${fmtS(nd)}.`);render();openSheet(p.id);toast('Relance repoussée');return}
  if(t.hasAttribute('data-done')){openFait(p,'fait');return}
  if(t.hasAttribute('data-chg')){openFait(p,'chg');return}
  if(t.hasAttribute('data-slots')){const s=$('slots');if(!s)return;s.hidden=!s.hidden;if(!s.hidden){s.scrollIntoView({block:'center',behavior:reduced?'auto':'smooth'});if(G.on&&gValid())gProches().then(()=>{const b=$('slots-g');if(b)b.innerHTML=slotsG(p)})}return}
  if(t.dataset.meetg){const ge=gLibres().find(x=>x.id===t.dataset.meetg);if(ge)await calerMeet(p,ge.d,ge.h,ge);return}
  if(t.hasAttribute('data-meetcustom')){formSheet('Caler l\'appel',[{k:'d',l:'Date',type:'date',v:iso(d(1))},{k:'h',l:'Heure',type:'time',v:'18:00'}],'Caler',async g=>{await calerMeet(p,g.d,g.h)});return}
  if(t.dataset.meet!==undefined){const [dd,hh]=t.dataset.meet.split('|');await calerMeet(p,dd,hh);return}
  if(t.hasAttribute('data-lm')){await lmSent(p);return}
  if(t.hasAttribute('data-unlm')){await upd('prospects',p.id,{lm_envoye:null},p);render();openSheet(p.id);toast('Lead magnet : annulé');return}
  if(t.hasAttribute('data-unvid')){await upd('prospects',p.id,{vid_envoyee:false,vid_vue:false},p);render();openSheet(p.id);toast("Vidéo d'offre : annulé");return}
  if(t.hasAttribute('data-vid')){await upd('prospects',p.id,{vid_envoyee:true},p);await addNote(p,"Vidéo d'offre envoyée.");render();openSheet(p.id);toast("Vidéo d'offre marquée envoyée");return}
  if(t.hasAttribute('data-prep')){openPrep(p);return}
  if(t.hasAttribute('data-present')){openPresent(p);return}
  if(t.hasAttribute('data-contrat')){await envoyerContrat(p,t);return}
  if(t.dataset.contratre){const m=msgContrat(p,t.dataset.contratre);if(p.tel)window.open(wa(p.tel,m),'_blank','noopener');else{navigator.clipboard&&navigator.clipboard.writeText(m).catch(()=>{});toast('Message + lien copiés')}return}
  if(t.hasAttribute('data-sent')){const patch={recap_envoye:true};if(p.etape!=='r2'){patch.etape='r2';patch.chance=BASE.r2}patch.action='Relancer après le R2';patch.next_date=iso(d(2));await upd('prospects',p.id,patch,p);await addNote(p,'Récap de l’offre et contrat envoyés.');closePresent();render();openSheet(p.id);toast('Récap + contrat marqués envoyés');return}
  if(t.hasAttribute('data-note')){const i=$('note-'+p.id);if(i.value.trim()){await addNote(p,i.value.trim());openSheet(p.id);toast('Note ajoutée')}return}
  }catch(err){console.error(err)}
});
// Paiement du renouvellement reçu : on prolonge à partir de la fin actuelle et on note la vente
async function renouvele(a,rn,mode){
  const deb=a.fin&&diff(a.fin)>0?a.fin:TODAY;
  await upd('athletes',a.id,{offre:rn.offre,prix:rn.prix,debut:deb,fin:iso(new Date(new Date(deb+'T12:00:00').getTime()+(rn.jours||91)*DAY))},a);
  const v=await ins('ventes',{date:TODAY,prenom:a.prenom,offre:'Renouvellement · '+(rn.offre||''),montant:rn.prix,mode:mode||'stripe',facture:false});S.ventes.unshift(v);
  const R={...RENOUV()};delete R[a.id];await setReg('renouv',R);render();toast(`${prenom(a.prenom)} renouvelé · ${eur(rn.prix)}`);
}
// Lien Stripe + référence (p_<prospect> ou r_<athlète>) : Stripe la renvoie à QG au paiement
const payUrl=(u,ref)=>u?u+(u.includes('?')?'&':'?')+'client_reference_id='+encodeURIComponent(ref):u;
// Idée de contenu en 5 secondes (écrite ou dictée)
function openIdee(){
  formSheet('Idée de contenu',[{k:'type',l:'C\'est pour',type:'select',v:'reel',opts:[{v:'reel',t:'Un réel Instagram'},{v:'yt',t:'Une vidéo YouTube (lien /go/ traçable)'}]},{k:'titre',l:'L\'idée',req:true,ph:'Comment je choisis le jour où je PR'},{k:'slug',l:'Nom du lien /go/… (YouTube, facultatif)',ph:'jourpr'}],'Ajouter',async g=>{
    const reel=g.type==='reel';let slug=(reel?'r-':'')+(g.slug?g.slug.toLowerCase().replace(/[^a-z0-9_-]/g,''):slugify(g.titre));slug=slug.slice(0,40)||'idee';let n=2;const b=slug;while(S.videos.some(v=>v.slug===slug)||S.liens.some(l=>l.slug===slug))slug=b+'-'+n++;
    const r=await ins('videos',{slug,titre:g.titre,statut:1});S.videos.push(r);if(reel)await setReg('types_contenus',{...TYPES(),[slug]:'reel'});
    closeSheet();if(route!=='videos')location.hash='videos';else render();toast(reel?'Idée de réel ajoutée':'Idée ajoutée · lien /go/'+slug)},
    '<button class="btn sm" data-micidee type="button" style="margin-top:6px">'+ICON.mic+' Dicter l\'idée</button>');
}
// qg-v59 : lien caché « YouTube » d'une vidéo publiée = où va son « Lien vidéo » quand elle n'a pas de page (404.html ne peut pas lire la table vidéos, seulement les liens)
async function ytLien(v){
  if(!v||v.statut!==4||isReel(v)||!ytId(v.youtube_url))return;
  const cible='https://youtu.be/'+ytId(v.youtube_url),ex=S.liens.find(l=>l.video_slug===v.slug&&/^youtube$/i.test(String(l.nom).trim()));
  if(ex&&ex.cible===cible)return;
  let sl=ex?ex.slug:(v.slug+'-youtube').slice(0,40);if(!ex){const b=sl;let n=2;while(S.liens.some(l=>l.slug===sl)||S.videos.some(x=>x.slug===sl))sl=b+'-'+n++}
  const r=await q(T('liens').upsert({slug:sl,video_slug:v.slug,nom:'YouTube',cible}).select().single());S.liens=S.liens.filter(l=>l.slug!==r.slug).concat(r);
}
async function ytSync(){let n=0;for(const v of S.videos.filter(x=>x.statut===4)){const a=S.liens.length;try{await ytLien(v)}catch(_){}if(S.liens.length!==a)n++}return n}
function openYtUrl(v){formSheet('Lien YouTube · '+v.titre,[{k:'u',l:'Adresse de la vidéo sur YouTube',type:'url',req:true,ph:'https://youtu.be/…',v:v.youtube_url||''}],'Enregistrer',async g=>{if(!ytId(g.u))return toast('Ce n\'est pas un lien YouTube');await q(T('videos').update({youtube_url:g.u}).eq('slug',v.slug));v.youtube_url=g.u;await ytLien(v);closeSheet();ytLoad(true);render();toast('Lien YouTube enregistré')})}
// Micro du navigateur (Safari et Chrome sur Mac) → texte dans le champ
function dicter(inp,fin){const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!inp)return;if(!SR){toast('Pas de micro ici : écris-le');inp.focus();return}try{const r=new SR();r.lang='fr-FR';r.onresult=ev=>{inp.value=ev.results[0][0].transcript;fin&&fin(inp.value)};r.onerror=()=>{toast('Micro refusé : écris-le');inp.focus()};r.start();toast("Je t'écoute…")}catch(_){toast('Pas de micro ici : écris-le');inp.focus()}}
function trListe(l){const b=$('trlist');if(!b)return;b.innerHTML=l.length?`<div class="lines">${l.map(x=>`<div class="line"><span class="l trl">${x.avant?trMed(x.avant,''):''}${x.apres?trMed(x.apres,''):''}<span>${esc(x.titre)}<small>${esc(x.prenom||'')}${x.mots?' · '+esc(x.mots):''}</small></span></span><span class="r"><button class="btn sm" data-deltr="${x.id}" aria-label="Supprimer">✕</button></span></div>`).join('')}</div>`:'<p class="empty">Aucune transfo. Ajoute une photo avant / après et le résultat en kilos.</p>'}
async function photo(f){if(!f)return null;const url=URL.createObjectURL(f);try{const img=new Image();await new Promise((ok,ko)=>{img.onload=ok;img.onerror=ko;img.src=url});const k=Math.min(1,700/Math.max(img.naturalWidth,img.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(img.naturalWidth*k);c.height=Math.round(img.naturalHeight*k);c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.78)}finally{URL.revokeObjectURL(url)}}
function openTransfo(){
  sheetId=null;
  showSheet(`<div class="sh"><div class="avb">+</div><div><h3>Nouvelle transfo</h3><span class="sub" style="color:var(--muted);font-size:12px">avec l'accord de l'athlète</span></div>${X}</div>
  <form class="sb form" id="trform"><div class="field"><label for="tr-t">Résultat</label><input class="inp" id="tr-t" required placeholder="Dips +25 kg en 3 mois"></div>
  <div class="field"><label for="tr-p">Athlète (prénom affiché)</label><input class="inp" id="tr-p" placeholder="Nicolas"></div>
  <div class="field"><label for="tr-m">Mots-clés (pour la proposer aux bons prospects)</label><input class="inp" id="tr-m" placeholder="dips, compète, débutant"></div>
  <div class="field"><label for="tr-a">Photo avant</label><input class="inp" id="tr-a" type="file" accept="image/*"></div>
  <div class="field"><label for="tr-b">Photo après</label><input class="inp" id="tr-b" type="file" accept="image/*"></div></form>
  <div class="sf"><button class="btn primary" form="trform" type="submit">Ajouter</button></div>`);
  $('trform').addEventListener('submit',async e=>{e.preventDefault();const b=sheet.querySelector('[form=trform]');b.disabled=true;b.textContent='Ajout…';
    try{const x={id:'t'+Date.now().toString(36),titre:$('tr-t').value.trim(),prenom:$('tr-p').value.trim(),mots:$('tr-m').value.trim(),avant:await photo($('tr-a').files[0]),apres:await photo($('tr-b').files[0])};
      await trSave([...(await trLoad()),x]);closeSheet();render();toast('Transfo ajoutée')}catch(err){console.error(err);b.disabled=false;b.textContent='Ajouter';toast('Photo illisible')}});
}
function openAddEv(dd,h,pre){pre=pre||{};
  formSheet(pre.dup?'Dupliquer':'Ajouter à l\'agenda',evFields({d:dd,h:h||'18:00',...pre}),pre.dup?'Créer la copie':'Ajouter',async g=>{const x=evVal(g);if(!x.t)return;try{localStorage.setItem('qg_aglast',x.k)}catch(_){}await addEvent(x);selDay=x.d;closeSheet();render();toast(G.on?'Ajouté · aussi dans Google Agenda':'Ajouté à l\'agenda')});
  agFormSync();if(pre.k){const k=$('g-k');if(k)k.dataset.touched='1'}}
// ---------- contrat signé en ligne : page /offre/?c=<id> (récap → signature au doigt → paiement Stripe) ----------
const CONTRAT_DEF=`CONTRAT DE COACHING · LEGACY

Entre {coach} (« le coach ») et {athlete} (« l'athlète »), le {date}.

1. Ce que le coach fournit
Accompagnement en street lifting « {offre} », pour l'objectif : {objectif}.
Inclus :
{services}

2. Durée
{jours} jours à partir du premier jour du programme, fixé ensemble après le paiement.

3. Prix
{prix}, payé en une fois avant le début du coaching. Pas de paiement en plusieurs fois.

4. Engagements de l'athlète
Suivre le programme, remplir ses séances dans l'appli, prévenir le coach en cas de douleur, de blessure ou d'indisponibilité.

5. Santé
L'athlète déclare être en état de pratiquer un sport intense ; en cas de doute, il consulte un médecin avant de commencer. Le coach n'est pas médecin et ne pose pas de diagnostic. Pendant les séances qu'il fait seul, l'athlète reste responsable de ses charges et de sa technique.

6. Rétractation et remboursement
L'athlète demande que le coaching commence tout de suite, avant la fin du délai légal de rétractation de 14 jours. S'il se rétracte pendant ces 14 jours, il paie la part du coaching déjà fournie et le reste lui est remboursé. Après ce délai, aucun remboursement.

7. Photos et vidéos
Les photos et vidéos de l'athlète ne sont publiées qu'avec son accord.

Signé en ligne par l'athlète.`;
const contratDe=p=>(S.contrats||[]).find(c=>c.prospect_id===p.id);
const lienOffre=id=>`${C.site}/offre/?c=${id}`;
function recapCell(p){
  const c=contratDe(p);
  if(p.etape==='gagne'){const a=S.athletes.find(x=>x.prospect_id===p.id),x=planDe(a);return x&&planReste(x)>0?`<span class="tag warn">Signé · ${planNbPaye(x)}/${x.plan.length} payé${planNbPaye(x)>1?'s':''}</span>`:'<span class="tag up">Signé · payé</span>'}
  if(c)return `<span class="quick">${c.signe_le?`<span class="tag up">Signé ${fmtS(c.signe_le.slice(0,10))}</span>`:`<span class="tag warn">Envoyé ${fmtS(c.created_at.slice(0,10))} · pas encore signé</span>`}<a class="btn sm" href="${lienOffre(c.id)}" target="_blank" rel="noopener">Voir</a>${c.signe_le?'':`<button class="btn sm" data-contratre="${c.id}">Renvoyer</button>`}</span>`;
  if(!p.offre_prete)return '<span style="color:var(--dim)">après le R2</span>';
  return S.contratsOk?'<button class="btn sm primary" data-contrat>Envoyer récap + contrat</button>':(p.recap_envoye?'<span class="tag warn">Envoyés · en attente</span>':'<button class="btn sm" data-sent>Marquer envoyés</button>');
}
function texteContrat(p,o,prix,svc){
  const m=S.reg.contrat_modele||CONTRAT_DEF;
  return m.replace(/\{coach\}/g,S.reg.coach_nom||'Richard, coach LEGACY').replace(/\{athlete\}/g,p.prenom).replace(/\{date\}/g,new Date().toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}))
    .replace(/\{offre\}/g,o.nom||'Coaching').replace(/\{objectif\}/g,p.objectif||'à préciser ensemble').replace(/\{services\}/g,svc.map(x=>'- '+x).join('\n')).replace(/\{jours\}/g,o.jours||91).replace(/\{prix\}/g,eur(prix));
}
const msgContrat=(p,id)=>`${prenom(p.prenom)}, comme promis voici le récap de ton offre LEGACY. Tu signes le contrat en bas de la page, et le paiement s'ouvre juste après : ${lienOffre(id)}`;
async function envoyerContrat(p,btn){
  if(!S.reg.contrat_modele){toast('Relis d\'abord le contrat : Réglages → Contrat');return}
  const o=offreOf(p),prix=p.montant||o.prix,svc=selSvc(p);
  if(btn){btn.disabled=true;btn.textContent='Préparation…'}
  let lien=null;
  try{lien=payUrl(o.lien_stripe&&prix===o.prix?o.lien_stripe:(await mkLien(o.nom+' · '+prenom(p.prenom),prix)).url,'p_'+p.id)}catch(err){toast('Lien Stripe pas créé : '+err.message)}
  const c=await ins('contrats',{prospect_id:p.id,prenom:p.prenom,offre:o.nom,prix,jours:o.jours||91,services:svc,objectif:p.objectif||null,texte:texteContrat(p,o,prix,svc),lien_paiement:lien});
  S.contrats.unshift({id:c.id,prospect_id:p.id,created_at:c.created_at,signe_le:null,prix});
  const m=msgContrat(p,c.id);if(p.tel)window.open(wa(p.tel,m),'_blank','noopener');else navigator.clipboard&&navigator.clipboard.writeText(m).catch(()=>{});
  const patch={recap_envoye:true,action:'Relancer après le R2',next_date:iso(d(2))};if(p.etape!=='r2'){patch.etape='r2';patch.chance=BASE.r2}
  await upd('prospects',p.id,patch,p);await addNote(p,`Récap + contrat envoyés (${eur(prix)})${lien?' avec le lien de paiement':''}.`);
  closePresent();render();openSheet(p.id);toast(p.tel?'WhatsApp ouvert avec le lien':'Message + lien copiés');
}
// paiements reçus pendant que QG était fermé (webhook Stripe) : le flash, une fois
async function aFeter(){const L=S.reg.a_feter||[];if(!L.length)return;await setReg('a_feter',[]);for(const x of L){flash(x);await new Promise(o=>setTimeout(o,reduced?800:2000))}}
// ---------- notifications (résumé du matin, « X a payé ») ----------
const NOTIF={etat:'?'};
async function notifEtat(){try{if(!('serviceWorker' in navigator)||!('PushManager' in window)){NOTIF.etat='non';return}const r=await navigator.serviceWorker.getRegistration();const s=r&&await r.pushManager.getSubscription();NOTIF.etat=s&&Notification.permission==='granted'?'on':'off'}catch(_){NOTIF.etat='non'}}
const b64u=s=>{const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))};
async function notifOn(){
  if(!('serviceWorker' in navigator)||!('PushManager' in window))return toast('Ce navigateur ne reçoit pas de notifications');
  if(await Notification.requestPermission()!=='granted')return toast('Notifications refusées dans le navigateur');
  const {data,error}=await SB.functions.invoke('notif',{body:{cle:true}});if(error||!data||!data.cle)return toast('Notifications pas encore branchées');
  const r=await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;
  const sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(data.cle)});
  const j=sub.toJSON(),L=(await q(T('reglages').select('valeur').eq('cle','push_abos')))[0]?.valeur||[];
  await setReg('push_abos',[...L.filter(x=>x.endpoint!==j.endpoint),j]);NOTIF.etat='on';render();toast('Notifications activées sur cet appareil');
}
const stripeAutoOk=()=>{const w=S.reg.stripe_whsec;return !!(w&&w.mode&&(STRIPE.ok===null||w.mode===(STRIPE.test?'test':'live')))};
// « Fait » : il note ce qu'il a fait (vocal, lead magnet, message…), choisit la prochaine étape et QUAND la faire
const dowNext=k=>{let n=1;while(d(n).getDay()!==k)n++;return iso(d(n))};
function openFait(p,mode){
  const lm=p.action===NEXT.lm;
  const defFait=p.action||NEXT[p.etape]||'';
  const defNext=lm?NEXT.contacte:mode==='chg'?(p.action||NEXT[p.etape]||'Relancer'):p.etape==='r2'?'Relancer après le R2':p.etape==='nouveau'?(p.lm_envoye?NEXT.contacte:NEXT.lm):NEXT[p.etape]||'Relancer';
  const defDate=mode==='chg'&&p.next_date?p.next_date:iso(d(2));
  const FAITS=['Lead magnet envoyé','Vocal envoyé pour caler le R1','Message envoyé','Relance envoyée','Appel fait'];
  const NEXTS=["Relancer","Vérifier s'il a vu mon message","Relancer pour caler le R1",NEXT.lm,NEXT.contacte,'Caler le R2','Relancer après le R2'];
  const DATES=[['Demain',iso(d(1))],['Dans 2 j',iso(d(2))],['Vendredi',dowNext(5)],['Samedi',dowNext(6)],['Lundi',dowNext(1)],['Dans 1 sem.',iso(d(7))]];
  const chip=(attr,v,t)=>`<button type="button" class="btn sm" ${attr}="${esc(v)}">${esc(t||v)}</button>`;
  sheetId=null;
  showSheet(`<div class="sh"><div class="avb">✓</div><div><h3>${mode==='fait'?"C'est fait":'Prochaine étape'} · ${esc(p.prenom)}</h3><small style="color:var(--muted)">${etapeT(p.etape)}</small></div>${X}</div>
  <form class="sb form" id="fform">
    ${mode==='fait'?`<div class="field"><label for="f-fait">Ce que tu as fait</label><input class="inp" id="f-fait" value="${esc(lm?'Lead magnet envoyé':defFait)}" placeholder="Vocal envoyé pour caler le R1"><div class="quick fchips">${FAITS.map(v=>chip('data-ffait',v)).join('')}</div></div>`:''}
    <div class="field"><label for="f-next">Prochaine étape</label><input class="inp" id="f-next" value="${esc(defNext)}" placeholder="Relancer"><div class="quick fchips">${NEXTS.map(v=>chip('data-fnext',v)).join('')}</div></div>
    <div class="field"><label for="f-date">Quand</label><input class="inp" id="f-date" type="date" value="${defDate}"><div class="quick fchips">${DATES.map(([t,v])=>`<button type="button" class="btn sm ${v===defDate?'on':''}" data-fdate="${v}">${t} <small style="color:var(--muted)">${fmtJ(v)}</small></button>`).join('')}</div></div>
  </form>
  <div class="sf"><button class="btn" type="button" data-fback>Retour</button><button class="btn primary" form="fform" type="submit">Enregistrer</button></div>`);
  const F=$('fform');
  sheet.querySelectorAll('[data-ffait]').forEach(b=>b.onclick=()=>{$('f-fait').value=b.dataset.ffait;if(/lead magnet/i.test(b.dataset.ffait)&&/lead magnet/i.test($('f-next').value))$('f-next').value=NEXT.contacte});
  sheet.querySelectorAll('[data-fnext]').forEach(b=>b.onclick=()=>{$('f-next').value=b.dataset.fnext});
  sheet.querySelectorAll('[data-fdate]').forEach(b=>b.onclick=()=>{$('f-date').value=b.dataset.fdate;sheet.querySelectorAll('[data-fdate]').forEach(x=>x.classList.toggle('on',x===b))});
  $('f-date').addEventListener('input',()=>sheet.querySelectorAll('[data-fdate]').forEach(x=>x.classList.toggle('on',x.dataset.fdate===$('f-date').value)));
  sheet.querySelector('[data-fback]').onclick=()=>openSheet(p.id);
  F.addEventListener('submit',async e=>{e.preventDefault();
    const fait=mode==='fait'?$('f-fait').value.trim():'';const next=$('f-next').value.trim()||'Relancer';const dd=$('f-date').value||null;
    const patch={action:next,next_date:dd};
    if(mode==='fait'){
      const estLM=/lead magnet/i.test(fait)&&!/vid[ée]o d'offre/i.test(fait);
      if(estLM&&!p.lm_envoye)patch.lm_envoye=TODAY;
      if(estLM&&p.etape==='nouveau'){patch.etape='contacte';patch.chance=BASE.contacte}
    }
    const quand=dd?` (${fmtJ(dd)})`:'';
    try{
      await addNote(p,mode==='fait'?`Fait : ${fait||defFait}. Prochaine étape : ${next}${quand}.`:`Prochaine étape : ${next}${quand}.`);
      await upd('prospects',p.id,patch,p);
    }catch(err){console.error(err);toast('Pas enregistré, réessaie');return}
    render();openSheet(p.id);toast(dd?`Noté · ${next} ${rel(dd)}`:'Noté');
  });
}
async function lmSent(p){const patch={lm_envoye:TODAY};if(['nouveau','contacte'].includes(p.etape)){patch.etape='contacte';patch.chance=BASE.contacte;patch.action=NEXT.contacte;patch.next_date=iso(d(2))}await upd('prospects',p.id,patch,p);await addNote(p,'Lead magnet envoyé.');render();openSheet(p.id);toast('Lead magnet noté · prochaine étape : caler le R1')}
async function calerMeet(p,dd,hh,ge0,auto){
  const r=quelR(p),k=r==='r1'?'r1':'r2c',from=p.etape;
  // qg-v60 : un rendez-vous Google déjà pris par une autre fiche n'est jamais relié une 2e fois
  if(ge0&&calPris(ge0.id,p.id)){const o=S.prospects.find(x=>x.id===CAL_PRIS.get(ge0.id).pid);toast(`Ce rendez-vous est déjà sur la fiche de ${o?o.prenom||o.insta:'quelqu\'un d\'autre'}`);return}
  let ge=ge0||await gTrouve(p,dd,hh);if(ge&&!ge0&&calPris(ge.id,p.id))ge=null;
  if(ge){dd=ge.d;hh=ge.h;CAL_PRIS.set(ge.id,{pid:p.id,t:Date.now()})}
  await addEvent({d:dd,h:hh,e:ge&&ge.e&&ge.e>hh?ge.e:plus(hh,30),t:r.toUpperCase()+' · '+(ge&&ge.cal?calNom(ge):p.prenom),s:r==='r1'?'Appel découverte':"Présentation de l'offre",k:'meet',pid:p.id,gcal:ge?ge.id:null,meet:ge?ge.meet:null});
  await upd('prospects',p.id,{etape:k,chance:BASE[k],action:NEXT[k],next_date:dd},p);
  if(from!==k)await addNote(p,`« ${etapeT(from)} » → « ${etapeT(k)} »`);
  await addNote(p,`${r.toUpperCase()} calé ${fmtJ(dd)} à ${hh}${ge?(ge.cal?' (réservé par Calendly)':' (déjà dans Google Agenda)'):''}.`);
  if(auto){render();toast(`${calNom(ge)} a réservé sur Calendly : ${p.prenom} passe en ${r.toUpperCase()} calé (${fmtJ(dd)} ${hh})`);return}
  closeSheet();render();openSheet(p.id);toast(ge?`${r.toUpperCase()} ${fmtJ(dd)} ${hh} : déjà dans ton Google Agenda${ge.cal?' (Calendly)':''}, relié sans doublon`:nextMeet(p)?`${r.toUpperCase()} calé ${fmtJ(dd)} ${hh} · lien Meet prêt, envoie-le depuis la fiche`:`${r.toUpperCase()} calé ${fmtJ(dd)} ${hh} · pense à envoyer le lien Meet`);
}
document.addEventListener('input',e=>{if(e.target.id==='as-txt')AS.texte=e.target.value;else if(e.target.id==='as-cons')AS.consigne=e.target.value});
document.addEventListener('change',e=>{if(e.target.id==='as-sel'){AS.sel=e.target.value;if(AS.res)asRefresh()}else if(e.target.id==='as-file'){const f=e.target.files;asAdd(f).then(()=>{});}});
// coller une capture (ordinateur : cmd+V n'importe où dans l'onglet Prospection)
document.addEventListener('paste',e=>{if(route!=='prospection'||!e.clipboardData)return;const fs=[...e.clipboardData.files].filter(f=>/^image\//.test(f.type));if(!fs.length)return;e.preventDefault();asAdd(fs)});
document.addEventListener('input',e=>{if(e.target.matches('[data-chance]')){const p=P();if(!p)return;p.chance=+e.target.value;$('chv-'+p.id).innerHTML=chanceHTML(p.chance)}});
document.addEventListener('change',async e=>{
  const p=P();
  if(e.target.matches('[data-svc]')&&p){const i=+e.target.dataset.svc;const s=e.target.checked?[...new Set([...(p.services||[]),i])]:(p.services||[]).filter(x=>x!==i);await upd('prospects',p.id,{services:s},p);e.target.closest('label').classList.toggle('off',!e.target.checked);return}
  if(e.target.matches('[data-chance]')&&p){await upd('prospects',p.id,{chance:+e.target.value},p);render();return}
  if(e.target.matches('[data-offre]')&&p&&e.target.value===''){await upd('prospects',p.id,{offre:null},p);render();toast('Offre : à définir');return}
  if(e.target.matches('[data-offre]')&&p){const o=S.offres.find(x=>x.id===e.target.value);if(o){await upd('prospects',p.id,{offre:o.nom,montant:o.prix},p);render();toast('Offre mise à jour')}}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){const p=$('agpop');if(p&&p.classList.contains('on')){popClose();render();return}closeSheet();closePresent()}if(e.key==='Enter'&&e.target.id&&e.target.id.startsWith('note-')){e.preventDefault();sheet.querySelector('[data-note]').click()}});
scrim.addEventListener('click',closeSheet);
function fromHash(){const h=location.hash.slice(1);route=TITLES[h]?h:'dashboard';if(h!=='crm'){filtre='all';rech=''}closeSheet();closePresent();render();countUp();window.scrollTo(0,0)}
window.addEventListener('hashchange',fromHash);
window.QG={S,SB,render,loadAll};
// Revenir sur le QG après 2 min ailleurs (autre onglet, téléphone en veille) : on relit la base, l'autre écran a pu changer des choses (qg-v49)
let cacheLe=0;
document.addEventListener('visibilitychange',async()=>{
  if(document.hidden){cacheLe=Date.now();return}
  if(!S.user||!cacheLe||Date.now()-cacheLe<120000||sheet.classList.contains('on'))return;
  const ae=document.activeElement;if(ae&&/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)&&ae.value)return;
  const y=scrollY;try{await loadAll();render();scrollTo(0,y)}catch(_){}
});

// ---------- démarrage / connexion ----------
async function start(){
  const {data:{session}}=await SB.auth.getSession();
  if(!session){$('loading').hidden=true;$('login').hidden=false;return}
  S.user=session.user.email;$('who').textContent=S.user;
  try{await loadAll()}catch(e){$('loading').innerHTML='<div style="text-align:center;color:var(--red)">Impossible de charger la base.<br><small>'+esc(e.message||'')+'</small><br><br><button class="btn" onclick="location.reload()">Réessayer</button></div>';return}
  $('loading').hidden=true;$('login').hidden=true;$('app').hidden=false;$('tabbar').hidden=false;
  fromHash();
  aFeter();notifEtat().then(()=>{if(route==='reglages')render()});
  osSync();
  ytSync().then(n=>{if(n&&route==='videos')render()});
  stripePing();
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
}
let loginEmail='',passMode=false;
$('login-switch').addEventListener('click',()=>{passMode=!passMode;$('login-pass').hidden=!passMode;$('login-code').hidden=true;$('login-email').hidden=false;$('login-btn').textContent=passMode?'Entrer':'Recevoir mon code';$('login-switch').textContent=passMode?'Recevoir un code par email':'Me connecter avec mon mot de passe';$('login-msg').textContent='';($('login-pass').hidden?$('login-email'):$('login-pass')).focus()});
$('loginform').addEventListener('submit',async e=>{
  e.preventDefault();const msg=$('login-msg'),code=$('login-code');
  if(passMode){
    msg.textContent='Connexion…';
    const {error}=await SB.auth.signInWithPassword({email:$('login-email').value.trim(),password:$('login-pass').value});
    if(error)msg.innerHTML='<span class="err">Email ou mot de passe refusé.</span>';
    return;
  }
  if(!code.hidden){
    msg.textContent='Vérification…';
    const {error}=await SB.auth.verifyOtp({email:loginEmail,token:code.value.trim(),type:'email'});
    if(error)msg.innerHTML='<span class="err">Code refusé ou expiré. Réessaie, ou redemande un code.</span>';
    return;
  }
  loginEmail=$('login-email').value.trim();msg.textContent='Envoi…';
  const {error}=await SB.auth.signInWithOtp({email:loginEmail,options:{emailRedirectTo:location.origin+location.pathname,shouldCreateUser:true}});
  if(error){msg.innerHTML='<span class="err">'+esc(error.message)+'</span>';return}
  code.hidden=false;code.focus();$('login-email').hidden=true;$('login-btn').textContent='Entrer';
  msg.innerHTML='Regarde tes mails : tape le <b>code à 6 chiffres</b>, ou clique sur le lien (vérifie les indésirables).';
});
SB.auth.onAuthStateChange((ev,session)=>{if(ev==='SIGNED_IN'&&session&&$('app').hidden){history.replaceState(null,'',location.pathname+(location.hash.includes('access_token')?'':location.hash));start()}});
start();
})();
