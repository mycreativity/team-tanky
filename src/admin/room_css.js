// The look of the control room (#462): the colours and sizes of art/admin/kit.py. Only this page has them; the game has style.css.
export const ROOM_CSS = `
.room{--ground:#121416;--rail:#0C0E0F;--panel:#1B1E21;--raised:#262A2E;--field:#0F1112;--line:#30363B;--edge:#50575E;--steel:#A9A69F;--c1:#F1ECE2;--c2:#B9B3A8;--c3:#989287;--on:#101112;
--accent:#F5C400;--accent-dim:#3A3210;--blue:#38A6EE;--blue-dim:#173448;--violet:#B794FF;--teal:#45C2A6;--good:#9FD36A;--good-dim:#283819;--orange:#F0A23A;--orange-dim:#42300F;--bad:#FF7F6B;--bad-dim:#47211C;
position:fixed;inset:0;display:grid;grid-template-columns:200px minmax(0,1fr);background:var(--ground);color:var(--c1);font:400 14px/20px Chivo,sans-serif;letter-spacing:0;text-align:left}
.room *{box-sizing:border-box}
.room h1,.room h2,.room h3,.room p,.room ul{margin:0;padding:0;text-transform:none;letter-spacing:0}
.room ul{list-style:none}
.room a{color:inherit;text-decoration:none}
.room button,.room input,.room select,.room textarea{font:inherit;color:inherit;letter-spacing:0;text-transform:none}
.room button{cursor:pointer;background:none;border:0;padding:0}
.room button:disabled{cursor:default}
.room :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.room .ic{flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.room .big,.room h1{font-family:"Big Shoulders Display",sans-serif;font-weight:800;text-transform:uppercase}
.room b.big{text-transform:none} .room .unithead>div:nth-of-type(1) b,.room .rail .at{text-transform:uppercase}
.room .mono{font-family:"Chivo Mono",monospace;font-size:13px}
.room .rail{background:var(--rail);overflow:auto;display:flex;flex-direction:column;padding:22px 12px 16px}
.room .brand{display:flex;gap:10px;align-items:center;padding:0 0 0 8px;margin-bottom:26px;line-height:18px;font-size:13px;color:var(--c2)}
.room .brand img{width:30px;height:30px}
.room .brand .big{display:block;color:var(--c1);font-size:20px;line-height:22px;white-space:nowrap}
.room .rail h3{font-size:12px;line-height:16px;font-weight:700;letter-spacing:1px;color:var(--c3);padding:0 12px;margin:0 0 8px}
.room .rail ul{margin-bottom:16px}
.room .rail li a{position:relative;display:flex;align-items:center;gap:12px;height:38px;margin-bottom:2px;padding:0 10px 0 14px;border-radius:7px;font-size:15px;font-weight:500;color:var(--c2)}
.room .rail li a:hover{color:var(--c1)}
.room .rail li a[aria-current]{background:var(--raised);color:var(--c1);font-weight:700}
.room .rail li a[aria-current]::before{content:"";position:absolute;left:0;top:9px;width:3px;height:20px;background:var(--accent)}
.room .rail li a[aria-current] .ic{color:var(--accent)}
.room .count{margin-left:auto;min-width:24px;height:20px;padding:0 6px;border-radius:4px;background:var(--accent);color:var(--on);font-size:12px;font-weight:700;line-height:20px;text-align:center}
.room .count:empty{display:none}
.room .count.bad{background:var(--bad)}
.room .foot{margin:auto 8px 0;padding-top:14px;border-top:1px solid var(--line);font-size:13px;color:var(--c2);display:grid;gap:4px}
.room .foot p{display:flex;gap:9px;align-items:center}
.room .foot .mono{font-size:12px;color:var(--c3);padding-left:17px}
.room .foot button{margin-left:auto;font-weight:700;color:var(--c1)}
.room .dot{display:inline-block;flex:none;width:8px;height:8px;border-radius:50%;corner-shape:round;background:currentColor}
.room .foot .dot{color:var(--good)} .room .foot .dot.off{color:var(--bad)}
.room .page{overflow:auto;padding:24px 32px 40px;scrollbar-gutter:stable}
.room .wrap{max-width:1400px;margin:0 auto;display:grid;grid-template-columns:minmax(0,1fr);gap:16px}
.room .head{display:flex;flex-wrap:wrap;gap:10px;align-items:center;min-height:62px}
.room .head>div:first-child{margin-right:auto}
.room .head h1{font-size:36px;line-height:40px}
.room .head p{color:var(--c2)}
.room .back{display:inline-flex;gap:6px;align-items:center;font-weight:600;color:var(--c2)}
.room .btn{display:inline-flex;gap:6px;align-items:center;justify-content:center;min-height:38px;padding:0 16px;border-radius:7px;border:1px solid var(--edge);background:var(--raised);font-weight:700;white-space:nowrap}
.room .btn:hover{border-color:var(--c2)}
.room .btn.go{background:var(--accent);border-color:var(--accent);color:var(--on)}
.room .btn.go:hover{filter:brightness(1.08)}
.room .btn.quiet{background:none;border-color:transparent;color:var(--c2)}
.room .btn.quiet:hover{color:var(--c1)}
.room .btn:disabled{background:var(--panel);border-color:var(--line);color:var(--c3);filter:none}
.room .btn[aria-pressed=true]{background:var(--c1);border-color:var(--c1);color:var(--on)}
.room .link{font-weight:700;color:var(--accent)}
.room .pick{position:relative;display:inline-flex;align-items:center;gap:8px;height:38px;padding-left:12px;border:1px solid var(--edge);border-radius:7px;background:var(--panel);font-size:13px;color:var(--c2)}
.room .pick select{appearance:none;-webkit-appearance:none;border:0;background:none;height:36px;padding:0 36px 0 0;font-size:14px;font-weight:700;color:var(--c1);cursor:pointer;outline-offset:0;field-sizing:content;max-width:100%}
.room .pick option{background:var(--panel);color:var(--c1)}
.room .pick .ic{position:absolute;right:11px;pointer-events:none}
.room .tabs{display:inline-flex;gap:2px;padding:3px;border:1px solid var(--edge);border-radius:7px;background:var(--panel)}
.room .tabs a,.room .tabs button{height:30px;padding:0 14px;border-radius:5px;font-weight:700;line-height:30px;color:var(--c2);white-space:nowrap}
.room .tabs a:hover,.room .tabs button:hover{color:var(--c1)}
.room .tabs [aria-current],.room .tabs [aria-pressed=true]{background:var(--c1);color:var(--on)}
.room .field{display:flex;align-items:center;gap:8px;height:38px;padding:0 12px;border:1px solid var(--edge);border-radius:6px;background:var(--field)}
.room .field:focus-within{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.room .field input{flex:1;min-width:0;height:100%;border:0;background:none;outline:none}
.room .field input::placeholder,.room textarea::placeholder{color:var(--c2)}
.room input.num,.room textarea{border:1px solid var(--edge);border-radius:6px;background:var(--field);height:36px;padding:0 12px;outline:none}
.room input.num{font:600 14px "Chivo Mono",monospace;width:92px}
.room textarea{width:100%;height:76px;padding:10px 14px;resize:vertical}
.room input.num:focus,.room textarea:focus,.room input.num.changed{border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}
.room input.num.bad{border-color:var(--bad);box-shadow:inset 0 0 0 1px var(--bad)}
.room .chip{display:inline-flex;gap:5px;align-items:center;height:22px;padding:0 9px;border-radius:5px;background:var(--raised);color:var(--c2);font-size:12px;font-weight:700;white-space:nowrap}
.room .chip .dot{width:7px;height:7px}
.room .chip.good{background:var(--good-dim);color:var(--good)} .room .chip.warn{background:var(--orange-dim);color:var(--orange)} .room .chip.bad{background:var(--bad-dim);color:var(--bad)} .room .chip.accent{background:var(--accent-dim);color:var(--accent)}
.room .good{color:var(--good)} .room .bad{color:var(--bad)} .room .warn{color:var(--orange)} .room .dim{color:var(--c3)} .room .soft{color:var(--c2)} .room .changedtext{color:var(--accent)}
.room .card{min-width:0;border:1px solid var(--line);border-radius:10px;background:var(--panel);padding:14px 20px 18px;display:flex;flex-direction:column}
.room .card>header{display:flex;gap:12px;justify-content:space-between;align-items:flex-start;margin-bottom:12px}
.room .card h2{font-size:16px;line-height:22px;font-weight:700}
.room .card header p{font-size:13px;line-height:18px;color:var(--c2)}
.room .card h2 a:hover{color:var(--accent)}
.room .card .note{margin-top:auto;padding-top:12px;font-size:13px;color:var(--c2)}
.room .grid>div:not(.stackcol):not(.one){display:grid} .room .grid{display:grid;gap:16px;grid-template-columns:repeat(12,minmax(0,1fr))}
.room .s3{grid-column:span 3}.room .s4{grid-column:span 4}.room .s5{grid-column:span 5}.room .s6{grid-column:span 6}.room .s7{grid-column:span 7}.room .s8{grid-column:span 8}.room .s9{grid-column:span 9}.room .s12{grid-column:span 12}
.room .kpis{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}
.room .kpi{position:relative;min-height:128px;padding:14px 18px}
.room a.kpi:hover,.room .card:has(h2 a:hover){border-color:var(--edge)}
.room .kpi span{font-weight:600;color:var(--c2)}
.room .kpi p{display:flex;gap:10px;align-items:baseline}
.room .kpi b{font:800 40px/46px "Big Shoulders Display",sans-serif}
.room .kpi em{font-style:normal;font-size:13px;font-weight:700;color:var(--c2)} .room .kpi em.good{color:var(--good)} .room .kpi em.bad{color:var(--bad)}
.room .kpi small{margin-top:auto;font-size:13px;color:var(--c3);white-space:nowrap}
.room .kpi .spark{position:absolute;right:14px;bottom:14px;width:74px}
.room .facts{display:flex;gap:32px;margin-left:auto}
.room .fact{display:flex;gap:11px;align-items:center;font-size:13px;line-height:18px;color:var(--c2)}
.room .fact>b{font:800 38px/38px "Big Shoulders Display",sans-serif;color:var(--c1)}
.room .fact strong{display:block;color:var(--c1);font-weight:600}
.room .bar2{display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.room .msg{display:flex;gap:14px;align-items:center;padding:10px 18px;border-radius:8px;background:var(--blue-dim)}
.room .msg .ic{color:var(--blue)} .room .msg p{color:var(--c2)} .room .msg.warn{background:var(--orange-dim);color:inherit} .room .msg.warn .ic{color:var(--orange)} .room .msg.bad{background:var(--bad-dim);color:inherit} .room .msg.bad .ic{color:var(--bad)}
.room .nothing{margin:auto;padding:28px 12px;text-align:center;max-width:420px;display:grid;justify-items:center;gap:6px}
.room .nothing b{font-size:16px;line-height:22px} .room .nothing p{color:var(--c2)}
.room .mark{display:grid;place-items:center;width:60px;height:60px;margin-bottom:10px;border-radius:12px;background:var(--raised);color:var(--c2)}
.room .mark.warn{background:var(--orange-dim);color:var(--orange)} .room .mark.good{background:var(--good-dim);color:var(--good)} .room .mark.bad{background:var(--bad-dim);color:var(--bad)}
.room .legend{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:13px;color:var(--c2);margin:-6px 0 8px}
.room .legend li{display:flex;gap:7px;align-items:center}
.room .legend i{width:10px;height:10px;border-radius:2px;background:var(--t)}
.room .blue{--t:var(--blue)}.room .teal{--t:var(--teal)}.room .violet{--t:var(--violet)}.room .red{--t:var(--bad)}.room .steel{--t:var(--steel)}.room .green{--t:var(--good)}.room .amber{--t:var(--orange)}.room .yellow{--t:var(--accent)}.room .shade{--t:#223442}
.room room-plot{display:block;margin-top:auto;min-width:0} .room .chart{display:block;width:100%;height:100%;font:400 12px Chivo,sans-serif;overflow:visible}
.room .chart rect{fill:var(--t)} .room .chart .grid{stroke:var(--line);fill:none} .room .chart text{fill:var(--c3)} .room .mid{text-anchor:middle} .room .end{text-anchor:end}
.room .chart .num{fill:var(--c1);font-size:14px;font-weight:700} .room .chart .ghost{fill:transparent} .room .chart .hit:hover .ghost{fill:rgba(241,236,226,.06)}
.room .line{fill:none;stroke:var(--t);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round} .room .area{fill:var(--t);opacity:.16} .room circle.end{fill:var(--t);stroke:var(--panel);stroke-width:2} .room .hover{fill:var(--t);opacity:0} .room .hover:hover{opacity:.9}
.room .chart .band{fill:var(--blue);opacity:.18} .room .chart .open{fill:var(--raised)} .room .chart .flag{stroke:var(--accent);stroke-dasharray:4 4} .room .chart .flagbox{fill:var(--accent-dim)} .room .chart .flagtext{fill:var(--accent);font-weight:700}
.room .chart .floor{stroke:var(--bad);stroke-dasharray:6 5} .room .chart .floortext{fill:var(--bad);font-weight:600}
.room .bar{display:block;height:10px;border-radius:2px;background:var(--raised);overflow:hidden} .room .bar i{display:block;height:100%;border-radius:2px;background:var(--t)}
.room .meters{display:grid;gap:14px} .room .meters li{display:grid;grid-template-columns:minmax(90px,170px) minmax(40px,1fr) auto;gap:4px 14px;align-items:center}
.room .meters .l{font-weight:600;display:flex;gap:10px;align-items:center;min-width:0} .room .meters .l a:hover{color:var(--accent)} .room .meters b{min-width:44px;text-align:right} .room .meters small{grid-column:2/-1;font-size:12px;line-height:16px;color:var(--c3)} .room .meters small.bad{color:var(--bad)}
.room .meters.tall{gap:18px} .room .meters.tall li{grid-template-columns:minmax(0,1fr) auto} .room .meters.tall .bar{grid-row:2;grid-column:1/-1} .room .meters.tall small{grid-column:1/-1}
.room .pairs{display:grid;gap:18px} .room .pairs li{display:grid;grid-template-columns:minmax(110px,170px) minmax(40px,1fr) 72px;gap:14px;align-items:center} .room .pairs .l{font-weight:600} .room .two{display:grid;gap:4px} .room .pairs .bar{height:9px} .room .pairs .v{text-align:right;line-height:17px} .room .pairs small{display:block;color:var(--c3);font-size:13px}
.room .scroll{overflow-x:auto} .room table{width:100%;border-collapse:collapse;user-select:text;-webkit-user-select:text}
.room th{padding:6px 12px 8px 0;font-size:13px;line-height:18px;font-weight:600;color:var(--c3);text-align:left;white-space:nowrap;border-bottom:1px solid var(--line)} .room th button{font-weight:600;display:inline-flex;gap:4px;align-items:center} .room th button[aria-pressed=true]{color:var(--c1)}
.room td{padding:9px 12px 9px 0;border-bottom:1px solid var(--line);vertical-align:middle} .room tbody tr:last-child td{border-bottom:0} .room td.r,.room th.r{text-align:right} .room td.soft{color:var(--c2)} .room td.n{white-space:nowrap}
.room tr[data-href]{cursor:pointer} .room tr[data-href]:hover td{background:rgba(241,236,226,.04)} .room tr[aria-current] td{background:var(--raised)} .room tr[aria-current] td:first-child{box-shadow:inset 3px 0 var(--accent)}
.room table.edge td:first-child,.room table.edge th:first-child{padding-left:16px}
.room .cellunit{display:flex;gap:12px;align-items:center;font-weight:600} .room td small{display:block;color:var(--c2);font-size:13px;line-height:18px;font-weight:400} .room td small.good{color:var(--good);font-weight:600}
.room .unit{display:inline-grid;place-items:center;flex:none;width:50px;height:34px;border-radius:5px;background:var(--steel);overflow:hidden} .room .unit img{width:88%;height:88%;object-fit:contain} .room .unit.m{width:72px;height:48px} .room .unit.l{width:138px;height:90px;border-radius:8px}
.room .face{flex:none;width:36px;height:36px;border-radius:5px;object-fit:cover;background:var(--raised)} .room .face.m{width:44px;height:44px} .room .face.l{width:84px;height:84px;border-radius:10px} .room .face.lad{width:66px;height:66px;border-radius:8px}
.room .week{display:grid;grid-template-columns:34px repeat(24,minmax(0,1fr));gap:3px;align-items:center;font-size:13px;color:var(--c2);margin-top:auto} .room .week a{height:27px;border-radius:2px;background:color-mix(in srgb,var(--blue) calc(var(--k)*100%),var(--raised))} .room .week small{font-size:11px;color:var(--c3);white-space:nowrap}
.room .ring circle{fill:none;stroke:var(--t);stroke-width:20} .room .ring text{fill:var(--c1);font:700 20px Chivo,sans-serif}
.room .pager{display:flex;gap:10px;align-items:center;color:var(--c2)} .room .pager span{margin-right:auto}
.room #bar{display:contents} .room .pub{position:sticky;bottom:-24px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:14px 16px;border:1px solid var(--accent);border-radius:10px;background:var(--raised);z-index:2} .room .pub[hidden]{display:none} .room .pub .n{display:grid;place-items:center;min-width:36px;height:36px;padding:0 8px;border-radius:6px;background:var(--accent);color:var(--on);font-size:16px;font-weight:700} .room .pub .t{margin-right:auto;min-width:0;max-width:52%} .room .pub .t p{color:var(--c2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.room .pub .t p.bad{color:var(--bad)}
.room dialog{border:1px solid var(--edge);border-radius:14px;background:var(--panel);color:var(--c1);width:min(640px,94vw);max-height:90vh;padding:28px;overflow:auto} .room dialog::backdrop{background:rgba(6,7,8,.74)}
.room dialog h1{font-size:32px;line-height:36px} .room dialog>form{display:grid;gap:16px} .room dialog .soft{color:var(--c2)} .room dialog label{display:grid;gap:8px;font-weight:700} .room dialog label span{font-weight:400;color:var(--c2)} .room dialog .acts{display:flex;gap:10px;justify-content:flex-end;padding-top:18px;border-top:1px solid var(--line)} .room dialog .acts .left{margin-right:auto} .room dialog .err{color:var(--bad);font-weight:600} .room dialog .err:empty{display:none}
.room .diffs{display:grid;gap:8px;max-height:38vh;overflow:auto} .room .diffs li{display:grid;grid-template-columns:auto minmax(0,1fr) auto 18px minmax(64px,auto) 60px;gap:12px;align-items:center;padding:8px 14px 8px 10px;border-radius:8px;background:var(--raised)} .room .diffs small{display:block;color:var(--c2);font-size:13px} .room .diffs .to{color:var(--accent);font-weight:700} .room .diffs .d{text-align:right;color:var(--c2);font-size:13px}
.room .versions{display:grid;gap:10px} .room .versions li{padding:12px 14px;border:1px solid var(--line);border-radius:8px;background:var(--raised)} .room .versions li.live{border-color:var(--good)} .room .versions p{color:var(--c2)} .room .versions pre{margin:8px 0;font:12px/18px "Chivo Mono",monospace;white-space:pre-wrap;color:var(--c2)} .room .versions .acts{border:0;padding:8px 0 0;justify-content:flex-start}
.room .toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);padding:12px 18px;border:1px solid var(--edge);border-radius:8px;background:var(--raised);font-weight:600;z-index:5} .room .toast:empty{display:none}
.room.closed{display:grid;grid-template-columns:1fr;place-items:center;background:linear-gradient(rgba(18,20,22,.45),rgba(18,20,22,.45)),url(assets/ui/keyart/forged.jpg) center/cover}
.room .signin{width:min(460px,94vw);padding:36px 40px 28px;border:1px solid var(--edge);border-radius:14px;background:var(--panel);display:grid;gap:14px;position:relative} .room .signin>img{position:absolute;width:68px;height:68px;top:-88px;left:50%;margin-left:-34px} .room .signin h1{font-size:38px;line-height:42px} .room .signin p{color:var(--c2);font-size:15px;line-height:22px} .room .signin label.t{display:grid;gap:6px;font-weight:700;margin-top:12px} .room .signin .field{height:46px} .room .signin .field.bad{border-color:var(--bad);box-shadow:inset 0 0 0 1px var(--bad)} .room .signin .err{color:var(--bad);font-size:14px;font-weight:600;line-height:20px} .room .signin .err:empty{display:none} .room .signin .btn{min-height:46px} .room .signin .last{border-top:1px solid var(--line);padding-top:18px;margin-top:8px;font-size:14px}
.room .tick{display:flex;gap:10px;align-items:center;cursor:pointer} .room .tick input{appearance:none;-webkit-appearance:none;width:20px;height:20px;margin:0;border:1px solid var(--edge);border-radius:4px;background:var(--field);display:grid;place-items:center} .room .tick input:checked{background:var(--accent);border-color:var(--accent)} .room .tick input[type=checkbox]:checked::after{content:"";width:6px;height:11px;margin-top:-3px;border:solid var(--on);border-width:0 2.6px 2.6px 0;transform:rotate(45deg);border-radius:0} .room .tick input[type=radio]:checked{background:var(--field);border-color:var(--edge)} .room .tick input[type=radio]:checked::after{content:"";width:10px;height:10px;border-radius:50%;corner-shape:round;background:var(--accent)}
.room .wait{opacity:.45;transition:opacity .2s .15s}
.room .grow{flex:1;min-width:0} .room .col{display:grid;gap:10px;align-content:start} .room .stackcol{display:grid;gap:16px;align-content:start} .room .up{transform:rotate(180deg)} .room .bluetext{color:var(--blue)} .room .full{fill:currentColor}
.room .changes{display:grid;gap:22px;padding-top:8px} .room .changes li{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:10px} .room .changes p,.room .changes small{color:var(--c2);font-size:13px} .room .changes b{overflow-wrap:anywhere}
.room .needs{display:grid;gap:8px} .room .needs a{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:11px 12px 11px 16px;background:var(--raised);border-left:4px solid var(--t);border-radius:0 7px 7px 0} .room .needs a:hover{background:#30353a} .room .needs small{display:block;color:var(--c2);font-size:13px;line-height:18px} .room .waiting{margin-top:auto;padding-top:14px;font-size:13px} .room .waiting ul{display:grid;gap:4px;padding-top:8px;color:var(--c2)} .room summary{cursor:pointer}
.room .huge{display:flex;gap:16px;align-items:baseline;color:var(--c2);padding:4px 0 16px;border-bottom:1px solid var(--line)} .room .huge b{font:800 60px/60px "Big Shoulders Display",sans-serif;color:var(--c1)}
.room .rows{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px 12px;margin:14px 0} .room .rows dt{color:var(--c2)} .room .rows dd{margin:0;font-weight:700;text-align:right} .room .roomleft{display:flex;gap:9px;align-items:center;margin-top:auto;padding-top:12px;border-top:1px solid var(--line)}
.room .about{display:flex;flex-wrap:wrap;gap:20px;align-items:flex-start} .room .about table{flex:1;width:auto;min-width:260px} .room table.plain td{border:0;padding:4px 12px 4px 0} .room table.tight td{padding:5px 8px 5px 0} .room table.tight tr[aria-current] td:first-child{padding-left:8px}
.room .fair{display:grid;gap:16px;margin:auto 0} .room .fair li{display:grid;grid-template-columns:minmax(80px,1fr) 62px minmax(60px,1.2fr) 62px;gap:10px;align-items:center;font-weight:600} .room .fair small{display:block;font-weight:400;font-size:12px;color:var(--c3)} .room .fair span:nth-of-type(1){text-align:right} .room .split{position:relative;height:12px;background:var(--steel);display:block} .room .split i{display:block;height:100%;background:var(--t);border-right:2px solid var(--panel)} .room .split::after{content:"";position:absolute;left:50%;top:-6px;bottom:-6px;border-left:1px dashed var(--c3)}
.room .ringed{display:flex;flex-wrap:wrap;gap:20px;align-items:center;margin:auto 0} .room .legend.col{display:grid;gap:14px;margin:0} .room .legend.col li{align-items:flex-start} .room .legend.col i{margin-top:5px} .room .legend.col b{color:var(--c1);display:block} .room .legend.col small{font-size:13px}
.room .len{display:grid;grid-template-columns:auto minmax(70px,1fr);gap:12px;align-items:center} .room td .len b{text-align:right} .room .one{display:grid;align-content:start} .room .split2>div{display:grid;gap:14px;align-content:start} .room .split2>.s7>.card{padding:8px 16px 8px 0}
.room .battle{gap:16px} .room .battle>header{margin:0} .room .h{font-size:20px;line-height:26px} .room .three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px} .room .three>div{padding:8px 12px;border-radius:7px;background:var(--raised);min-width:0} .room .three small,.room .unithead small{display:block;color:var(--c2);font-size:13px} .room .three b{font-size:24px;line-height:30px;overflow-wrap:anywhere}
.room .sides{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px} .room .who{display:flex;gap:10px;align-items:center;min-height:44px} .room .who small{display:block;font-size:13px} .room .who a:hover{color:var(--accent)} .room .face.none{display:grid;place-items:center;color:var(--c2)} .room .side1 .rows{gap:6px 10px} .room .kinds{display:grid;gap:6px;padding:8px 0} .room .kinds li{display:flex;gap:10px;align-items:center;font-weight:600} .room .kinds small{margin-left:auto;color:var(--c2);font-weight:400;white-space:nowrap} .room .narrow{display:none}
.room .edgebad{border-left:4px solid var(--bad);gap:4px} .room .dhead{display:flex;gap:12px;justify-content:space-between;align-items:center} .room .facts2{display:grid;grid-template-columns:120px minmax(0,1fr);gap:8px 14px;margin:16px 0} .room .facts2 dt{color:var(--c2)} .room .facts2 dd{margin:0;overflow-wrap:anywhere} .room dialog h2{font-size:16px;margin:0} .room tr.go{cursor:pointer} .room tr.go:hover td{background:rgba(241,236,226,.04)}
.room .cohort{display:grid;grid-template-columns:minmax(96px,1.6fr) repeat(var(--n),minmax(0,1fr));gap:4px;align-items:center} .room .cohort small{font-size:12px;line-height:16px;color:var(--c3);display:block} .room .cohort span{display:grid;place-items:center;height:42px;border-radius:4px;font-weight:700;background:color-mix(in srgb,var(--blue) calc(18% + var(--k)*82%),var(--panel))} .room .cohort span.full{color:var(--on)}
.room .ranked{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:8px 10px;margin-top:auto} .room .ranked a{height:150px;display:flex;flex-direction:column;justify-content:flex-end;text-align:center} .room .ranked i{display:block;min-height:1px;background:var(--blue);border-radius:2px 2px 0 0} .room .ranked a:hover i{filter:brightness(1.15)} .room .ranked div{display:grid;justify-items:center;gap:4px;font-weight:600} .room .ranked .face{width:100%;max-width:42px;height:auto;aspect-ratio:1}
.room .rule{margin-top:18px;padding-top:14px;border-top:1px solid var(--line)} .room .trio{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:18px;padding-top:14px;border-top:1px solid var(--line);color:var(--c2)} .room .trio b{display:block;font:800 32px/36px "Big Shoulders Display",sans-serif;color:var(--c1)}
.room .look{width:66px;height:44px;object-fit:cover;border-radius:5px;background:var(--raised)} .room img.look[src*=sticker]{object-fit:contain;padding:3px} .room .hardly{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px} .room .hardly li{display:flex;gap:12px;align-items:center} .room .hardly small{display:block;color:var(--c2);font-size:13px}
.room th a{display:inline-flex;gap:4px;align-items:center} .room th a:hover,.room th a.on{color:var(--c1)} .room .mini{min-height:0;padding:10px 16px} .room .mini span{color:var(--c2);font-weight:600} .room .mini p{display:flex;flex-wrap:wrap;gap:0 10px;align-items:baseline} .room .mini b{font-size:30px;line-height:36px} .room .mini small{color:var(--c3);font-size:13px}
.room .rules{display:grid;grid-template-columns:230px minmax(0,1fr);gap:16px;align-items:start} .room .list{padding:14px 8px;position:sticky;top:0} .room .list h3{font-size:12px;line-height:16px;letter-spacing:1px;color:var(--c3);padding:0 10px;margin:14px 0 6px} .room .list h3:first-child{margin-top:0} .room .list li a{position:relative;display:flex;gap:10px;align-items:center;min-height:40px;padding:3px 10px;border-radius:6px;font-weight:500;color:var(--c2)} .room .list li a:hover{color:var(--c1)} .room .list li a[aria-current]{background:var(--raised);color:var(--c1);font-weight:700} .room .list li a[aria-current]::before{content:"";position:absolute;left:0;top:10px;bottom:10px;width:3px;background:var(--accent)} .room .list li .dim{margin-left:auto} .room .list .tick{padding:6px 10px}
.room .unithead{flex-direction:row;flex-wrap:wrap;gap:14px 28px;align-items:center;padding:14px 18px} .room .unithead b.big{display:block;font-size:26px;line-height:30px} .room .unithead>div:nth-of-type(1){margin-right:auto} .room .unithead>div:nth-of-type(1) b{font-size:32px;line-height:36px}
.room .fold{padding:0} .room .fold summary{display:flex;gap:10px;align-items:center;padding:13px 18px;list-style:none} .room .fold summary::-webkit-details-marker{display:none} .room .fold summary .dim{margin-left:auto} .room .fold:not([open]) summary .ic{transform:rotate(-90deg)} .room .fold .vals{padding:0 18px 6px}
.room .val{display:grid;grid-template-columns:minmax(150px,1fr) 240px 92px 74px 104px;gap:14px;align-items:center;min-height:62px;padding:8px 0;border-top:1px solid var(--line)} .room .val label{min-width:0} .room .val label b{font-weight:600} .room .val small{display:block;font-size:13px;line-height:17px;color:var(--c2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden} .room .val .marks svg{display:block;width:100%;overflow:visible} .room .val .was{font-size:13px;line-height:17px;text-align:right} .room .vals.long .val{grid-template-columns:72px minmax(180px,1fr) 200px 92px 74px 120px} .room .vals.long .val:first-child{border-top:0} .room .val small.mono{font-size:12px}
.room table.side td{white-space:nowrap} .room table.side td b{font-weight:600} .room table.side td.ch b{color:var(--accent)} .room table.side td .bar{height:4px;width:64px;margin:5px 0 0 auto}
.room .ladder{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:12px;margin:0;padding:0;list-style:none;text-align:center} .room .ladder li{display:grid;justify-items:center;gap:6px;align-content:start} .room .ladder .face{width:100%;max-width:66px;height:auto;aspect-ratio:1} .room .ladder input{width:100%;max-width:92px;text-align:center;padding:0 4px} .room .ladder small{font-size:12px}
.room .ranks{display:flex;flex-wrap:wrap;gap:14px} .room .drop{border-radius:8px;padding:8px;background:var(--field);border:1px solid var(--line)} .room .drop.over{border-color:var(--accent)} .room .drop h3{font-size:13px;color:var(--c2);padding:0 4px 8px} .room .drop.empty{display:grid;place-items:center;border-style:dashed;color:var(--c3);min-width:150px;max-width:190px;text-align:center} .room .tiles{display:flex;flex-wrap:wrap;gap:8px} .room .tile{width:116px;display:grid;gap:3px;justify-items:start;text-align:left;padding:6px;border-radius:7px;background:var(--raised);border:1px solid transparent} .room .tile:hover{border-color:var(--edge)} .room .tile.changed{border-color:var(--accent)} .room .tile small{font-size:12px;line-height:16px} .room .unit.w{width:100%;height:62px}
.room .gives{display:flex;flex-wrap:wrap;gap:16px 40px} .room .gives label{display:grid;gap:6px} .room .gives label>span{display:flex;gap:8px;align-items:center}
.room .snd{display:flex;gap:14px;align-items:center;padding:10px 0;border-top:1px solid var(--line)} .room .snd:first-child{border-top:0} .room .play{display:grid;place-items:center;flex:none;width:44px;height:44px;border-radius:8px;background:var(--raised);border:1px solid var(--edge)} .room .play:hover{border-color:var(--c2)} .room .play.on,.room .snd.on .play{background:var(--accent);border-color:var(--accent);color:var(--on)} .room .code{display:inline-flex;gap:6px;align-items:center;color:var(--c3)} .room .code:hover{color:var(--accent)} .room .nums{display:flex;flex-wrap:wrap;gap:4px} .room .nums button{min-width:30px;height:30px;border-radius:5px;background:var(--raised);font-weight:700} .room .nums button[aria-pressed=true]{background:var(--c1);color:var(--on)} .room .snd .chip{min-width:92px;justify-content:center}
.room .player{display:grid;gap:10px} .room .player[hidden]{display:none} .room .player .second{font-size:13px} .room input[type=range]{accent-color:var(--accent);width:200px}
.room td.r+td:not(.r),.room th.r+th:not(.r){padding-left:16px} .room .len.back{grid-template-columns:minmax(40px,1fr) auto} .room .len.back b{min-width:28px} .room .named{display:flex;gap:18px;align-items:center} .room .head .back{margin-bottom:8px}
.room .nav{display:contents} .room .rail .at,.room .rail>.count,.room .menubtn{display:none} .room .rail .foot{margin-top:auto} .room .vals.long .val .marks:empty{display:block}
@media (max-width:1180px){.room .grid>*{grid-column:span 12}.room .facts{gap:18px;margin-left:0}.room .val{grid-template-columns:minmax(140px,1fr) 150px 92px 60px 96px}.room .vals.long .val{grid-template-columns:72px minmax(150px,1fr) 120px 92px 60px 96px}}
@media (max-width:900px){
.room .kpi .spark{display:none} .room .bar2>p.grow{flex:1 1 260px}
.room{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr)}
.room .rail{flex-direction:row;align-items:center;gap:0;padding:max(6px,env(safe-area-inset-top)) max(6px,env(safe-area-inset-right)) 6px max(14px,env(safe-area-inset-left));min-height:56px;border-bottom:1px solid var(--line);overflow:visible;z-index:6}
.room .brand{margin:0;padding:0} .room .brand div{display:none} .room .brand img{width:28px;height:28px} .room .rail .at{display:block;flex:1;font-size:24px;line-height:28px;padding-left:12px} .room .rail>.count{display:block;margin:0 4px} .room .rail>.count:empty{display:none} .room .menubtn{display:grid;place-items:center;width:44px;height:44px;border-radius:7px}
.room .nav{display:none} .room.menu .menubtn{background:var(--raised)} .room.menu .nav{display:flex;flex-direction:column;position:fixed;inset:calc(57px + max(0px,env(safe-area-inset-top) - 6px)) 0 0;overflow:auto;background:var(--rail);padding:18px max(12px,env(safe-area-inset-right)) calc(18px + env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left))}
.room .rail ul{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:18px} .room .rail li a{height:48px;margin:0;font-size:16px;background:var(--panel)} .room .rail li a[aria-current]::before{top:12px;height:24px} .room .foot button{min-height:44px;padding:0 16px;border:1px solid var(--edge);border-radius:7px;background:var(--raised)}
.room .page{padding:14px max(14px,env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left));scrollbar-gutter:auto} .room .wrap,.room .grid,.room .stackcol{gap:12px}
.room .head{min-height:0;gap:8px} .room .head>div:first-child{width:100%;margin:0} .room .head:not(.own) h1{display:none} .room .head h1{font-size:30px;line-height:34px}
.room input:not([type=range]):not([type=checkbox]):not([type=radio]),.room select,.room textarea{font-size:16px!important} .room .pick,.room .field{height:44px} .room .pick select{height:42px} .room .btn{min-height:44px} .room input.num{height:44px} .room .back,.room .link,.room summary{min-height:40px;display:inline-flex;align-items:center} .room .fold summary{display:flex}
.room .narrow{display:inline-flex} .room .pick.narrow{display:flex} .room .pick.narrow select{flex:1} .room .rules{grid-template-columns:minmax(0,1fr)} .room .rules>.list{display:none} .room .chip[href]{height:40px;font-size:14px}
.room .tabs{max-width:100%;overflow-x:auto;scrollbar-width:none} .room .tabs a{height:38px;line-height:38px} .room .bar2>.tabs{border:0;border-bottom:1px solid var(--line);border-radius:0;background:none;padding:0;width:100%} .room .bar2>.tabs a[aria-current]{background:none;color:var(--accent);box-shadow:inset 0 -3px var(--accent);border-radius:0}
.room .pub{bottom:calc(-24px - env(safe-area-inset-bottom));padding-bottom:calc(12px + env(safe-area-inset-bottom));margin:0 -14px calc(-24px - env(safe-area-inset-bottom));border-width:1px 0 0;border-radius:0} .room .pub .t{flex:1;max-width:none} .room .toast{width:max-content;max-width:90vw}
.room .split2.picked>.s7,.room .split2:not(.picked)>.s5{display:none!important} .room .battle .narrow{display:inline-flex}
}
@media (max-width:700px){
.room .kpis{grid-template-columns:1fr 1fr;gap:10px} .room .kpis>:last-child:nth-child(odd){grid-column:span 2} .room .kpi{min-height:100px;padding:11px 14px 12px} .room .kpi .spark{display:none} .room .kpis>:last-child:nth-child(odd) .spark{display:block} .room .kpi b{font-size:34px;line-height:40px} .room .kpi p{gap:8px} .room .kpi small{white-space:normal}
.room .card{padding:13px 16px 16px} .room .facts{width:100%;gap:10px;justify-content:space-between} .room .fact{display:grid;gap:0;align-content:start} .room .fact>b{font-size:32px;line-height:34px}
.room .bar2>.field{flex:1 1 100%!important} .room .bar2>.grow:empty{display:none} .room .meters li{grid-template-columns:minmax(80px,130px) minmax(30px,1fr) auto;gap:4px 10px} .room .pairs li{grid-template-columns:minmax(90px,1fr) minmax(40px,1.2fr) 70px;gap:10px}
.room table:not(.side):not(.plain),.room table:not(.side):not(.plain) tbody{display:block} .room table:not(.side):not(.plain) thead{display:none} .room table:not(.side):not(.plain) tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px 10px;padding:12px 0;border-bottom:1px solid var(--line)} .room table:not(.side):not(.plain) tr:last-child{border-bottom:0}
.room table:not(.side):not(.plain) td{display:block;border:0;padding:0!important;text-align:left;min-width:0;overflow-wrap:anywhere;font-size:13px} .room table:not(.side):not(.plain) td::before{content:attr(data-l);display:block;font-size:12px;line-height:16px;color:var(--c3);font-weight:400} .room table:not(.side):not(.plain) td:first-child{grid-column:1/-1;font-size:16px} .room table:not(.side):not(.plain) td:first-child::before{display:none} .room td:empty{display:none!important} .room tr[aria-current] td{background:none!important;box-shadow:none!important} .room table.two:not(.side):not(.plain) tr{grid-template-columns:repeat(2,minmax(0,1fr))} .room .len b{white-space:nowrap} .room table:not(.side):not(.plain) .len{display:block} .room table:not(.side):not(.plain) .len .bar{display:none} .room .split2>.s7>.card{padding:4px 16px}
.room table.side td:first-child,.room table.side th:first-child{position:sticky;left:0;background:var(--panel);z-index:1} .room table.side .cellunit .unit{display:none}
.room .val,.room .vals.long .val{grid-template:"l i" auto "m u" auto "w w" auto/minmax(0,1fr) 96px;gap:6px 12px;padding:12px 0} .room .val label{grid-area:l} .room .val .marks{grid-area:m;align-self:center} .room .val input{grid-area:i;width:96px} .room .val>.soft{grid-area:u;font-size:13px} .room .val .was{grid-area:w;display:flex;gap:14px;justify-content:flex-end;align-items:center} .room .val .was br{display:none} .room .val .was:empty{display:none} .room .val .was .link{min-height:32px} .room .vals.long .val>.unit,.room .vals.long .val>span:first-child{display:none}
.room .unithead{gap:12px 18px} .room .unithead>div:nth-of-type(1){margin:0;flex:1} .room .unithead .unit.l{width:110px;height:72px} .room .unithead>div:not(:nth-of-type(1)){flex:1 0 28%} .room .unithead b.big{font-size:22px;line-height:26px} .room .fold{padding:0} .room .fold summary .soft{display:none} .room .fold .vals{padding:0 16px 4px}
.room .ladder{grid-template-columns:repeat(5,minmax(0,1fr));gap:16px 8px} .room .ladder b{font-size:12px} .room .ladder input{font-size:14px!important} .room .drop{width:100%;max-width:none!important} .room .tile{width:calc(50% - 4px)} .room .gives{gap:14px 20px} .room .gives label{flex:1 0 40%}
.room .ranked{gap:6px 4px} .room .cohort{grid-template-columns:78px repeat(var(--n),minmax(0,1fr));gap:3px} .room .cohort span{height:38px;font-size:12px} .room .trio b{font-size:28px} .room .week{grid-template-columns:30px repeat(24,minmax(0,1fr));gap:2px} .room .ringed{justify-content:center}
.room .sides{gap:12px} .room .kinds li{flex-wrap:wrap;gap:2px 8px} .room .kinds small{margin:0;width:100%} .room .side1 .rows{font-size:13px} .room .three>div{padding:8px 10px} .room .three b{font-size:19px;line-height:26px} .room .who .face{width:36px;height:36px} .room .who b{overflow-wrap:anywhere}
.room .snd{flex-wrap:wrap;gap:8px 12px} .room .snd .grow{flex:1 1 60%} .room .snd .nums{order:5;width:100%} .room .nums button{min-width:40px;height:40px} .room .snd .chip{min-width:0} .room .player{gap:6px;max-height:46dvh;overflow:auto} .room input[type=range]{width:100%;height:32px} .room .player label{width:100%;flex-wrap:nowrap}
.room .pager .btn{padding:0 12px} .room .facts2{grid-template-columns:90px minmax(0,1fr)} .room .about table{min-width:0;width:100%;flex:1 1 100%} .room .about .col{width:100%;grid-template-columns:1fr 1fr} .room .named .face.l{width:64px;height:64px}
.room dialog{width:100vw;max-width:100vw;height:100dvh;max-height:100dvh;border:0;border-radius:0;margin:0;padding:calc(20px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))} .room dialog h1{font-size:28px;line-height:32px} .room dialog>form{min-height:100%;display:flex;flex-direction:column} .room dialog>form .acts{display:grid;grid-template-columns:1fr 1fr;margin-top:auto;border:0;position:sticky;bottom:0;background:var(--panel)} .room dialog .acts .left{display:none} .room dialog>form .acts .go{order:-1;grid-column:span 2} .room dialog>form .acts>.btn:nth-last-child(2):first-child,.room dialog>form .acts>.left:first-child+.btn{grid-column:span 2} .room .diffs{max-height:none} .room .diffs li{grid-template-columns:auto minmax(0,1fr) auto 16px auto;gap:8px} .room .diffs .d{display:none} .room .diffs .unit.m{width:50px;height:34px}
.room.closed{grid-template-rows:minmax(0,1fr)} .room .signin{padding:28px 22px 20px} .room .signin h1{font-size:32px;line-height:36px}
}
@media (max-width:900px) and (max-height:520px){.room.closed{overflow:auto} .room .signin>img{display:none} .room .rail{min-height:48px} .room.closed .signin{margin:12px 0}}
@media (max-width:380px){.room .ladder{grid-template-columns:repeat(4,minmax(0,1fr))} .room .ladder input{padding:0 2px}}
`;
