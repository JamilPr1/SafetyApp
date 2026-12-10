// Map shown in a web view (OpenStreetMap + Leaflet): works in the preview, Expo Go and builds with no map key.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { WebView } from "react-native-webview";

import { useI18n } from "@/src/i18n";

export type Marker = { id: string; lat: number; lng: number; label: string; emoji: string; hot?: boolean; fit?: boolean };
export type Circle = { lat: number; lng: number; radius: number };
export type Center = { lat: number; lng: number; zoom?: number };

type Props = { markers: Marker[]; circles?: Circle[]; center: Center; onPress?: (lat: number, lng: number) => void; testID?: string };

const page = (offlineText: string, c: Center) => `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<style>html,body,#m{height:100%;margin:0}
.pin{position:absolute;width:max-content;display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%)}
.pin .e{font-size:26px;line-height:30px}
.pin .l{font:600 12px sans-serif;background:#fff;color:#111;border-radius:8px;padding:2px 6px;box-shadow:0 1px 3px rgba(0,0,0,.35)}
.pin.hot .l{background:#C2410C;color:#fff}
#off{display:none;position:absolute;top:0;left:0;right:0;bottom:0;align-items:center;justify-content:center;font:16px sans-serif;color:#444;background:#eee;text-align:center;padding:16px}</style></head>
<body><div id="m"></div><div id="off"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
function post(o){var s=JSON.stringify(o);if(window.ReactNativeWebView)window.ReactNativeWebView.postMessage(s);else parent.postMessage(s,'*');}
function esc(s){var d=document.createElement('div');d.textContent=s==null?'':String(s);return d.innerHTML;}
var map,layer,fitted=null;
window.update=function(d){if(!map)return;layer.clearLayers();var pts=[];
(d.circles||[]).forEach(function(c){L.circle([c.lat,c.lng],{radius:c.radius,color:'#006600',weight:1,fillOpacity:.12}).addTo(layer);});
(d.markers||[]).forEach(function(m){L.marker([m.lat,m.lng],{icon:L.divIcon({className:'',iconSize:[0,0],html:'<div class="pin'+(m.hot?' hot':'')+'"><div class="l">'+esc(m.label)+'</div><div class="e">'+esc(m.emoji)+'</div></div>'})}).addTo(layer);if(m.fit)pts.push([m.lat,m.lng]);});
if(d.fitKey!==fitted){fitted=d.fitKey;if(pts.length>1)map.fitBounds(pts,{padding:[50,50],maxZoom:16});else if(pts.length==1)map.setView(pts[0],15);else map.setView([d.center.lat,d.center.lng],d.center.zoom||13);}};
window.addEventListener('message',function(e){try{var d=typeof e.data==='string'?JSON.parse(e.data):e.data;if(d&&d.type==='update')window.update(d);}catch(_){}});
if(!window.L){var o=document.getElementById('off');o.textContent=${JSON.stringify(offlineText)};o.style.display='flex';}
else{map=L.map('m',{zoomControl:false}).setView([${c.lat},${c.lng}],${c.zoom ?? 13});
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
layer=L.layerGroup().addTo(map);
map.on('click',function(e){post({type:'press',lat:e.latlng.lat,lng:e.latlng.lng});});
post({type:'ready'});}
</script></body></html>`;

export function MapView({ markers, circles, center, onPress, testID }: Props) {
  const { t } = useI18n();
  const [html] = useState(() => page(t("map_offline"), center));
  const [ready, setReady] = useState(false);
  const webRef = useRef<any>(null);
  const frameRef = useRef<any>(null);
  const pressRef = useRef(onPress);
  useEffect(() => {
    pressRef.current = onPress;
  }, [onPress]);

  const payload = useMemo(() => {
    const fitKey = markers.filter((m) => m.fit).map((m) => `${m.id}:${m.lat.toFixed(3)},${m.lng.toFixed(3)}`).join("|") + `#${center.lat},${center.lng}`;
    return JSON.stringify({ type: "update", markers, circles: circles ?? [], center, fitKey });
  }, [markers, circles, center]);

  const onMessage = useCallback((raw: unknown) => {
    try {
      const msg = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (msg?.type === "ready") setReady(true);
      if (msg?.type === "press") pressRef.current?.(msg.lat, msg.lng);
    } catch {
      // not a map message
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const handler = (e: MessageEvent) => {
      if (e.source === frameRef.current?.contentWindow) onMessage(e.data);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [onMessage]);

  useEffect(() => {
    if (!ready) return;
    if (Platform.OS === "web") frameRef.current?.contentWindow?.postMessage(payload, "*");
    else webRef.current?.injectJavaScript(`window.update(${payload});true;`);
  }, [ready, payload]);

  return (
    <View testID={testID} style={{ flex: 1, overflow: "hidden" }}>
      {Platform.OS === "web" ? (
        React.createElement("iframe", { ref: frameRef, srcDoc: html, title: "map", style: { border: 0, width: "100%", height: "100%" } })
      ) : (
        React.createElement(WebView as any, { ref: webRef, originWhitelist: ["*"], source: { html }, onMessage: (e: any) => onMessage(e.nativeEvent.data), style: { flex: 1 } })
      )}
    </View>
  );
}
