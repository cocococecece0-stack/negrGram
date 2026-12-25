// Rounded-bevel height field: a spherical cap at the rim transitions to a
// flat centre. Snell's law refracts a wallpaper ray (air -> crown glass).
// The engine renders only the rim strips; text and message pixels are never sampled.
export const vertexSource = `
precision mediump float;
attribute vec2 corner;
uniform vec2 viewport;
uniform vec4 rect;
varying vec2 local;
void main(){
  local=corner*rect.zw;
  vec2 clip=(rect.xy+local)/viewport*2.0-1.0;
  gl_Position=vec4(clip.x,-clip.y,0.,1.);
}`;
export const fragmentSource = `
precision mediump float;
uniform vec2 viewport, pointer, imgSize;
uniform vec4 rect;
uniform vec3 base, tint, incoming;
uniform sampler2D photo;
uniform float hasPhoto, radius, strength, dispersion, pressed, soft, darkFlat, adaptive;
varying vec2 local;
vec3 wallpaper(vec2 pixel){
  vec2 uv=clamp(pixel/viewport,0.0,1.0);
  if(hasPhoto>0.5){
    float cover=max(viewport.x/imgSize.x,viewport.y/imgSize.y);
    vec2 at=(pixel-viewport*.5)/(imgSize*cover)+.5;
    vec2 d=vec2(soft)/imgSize/cover;
    vec3 col=texture2D(photo,at).rgb;
    if (soft>0.1) col=(col*2.+texture2D(photo,at+d).rgb+texture2D(photo,at-d).rgb+
      texture2D(photo,at+vec2(-d.x,d.y)).rgb+texture2D(photo,at+vec2(d.x,-d.y)).rgb)/6.;
    return mix(col,vec3(.031,.071,.114),mix(.28,.39,uv.y));
  }
  if(darkFlat>.5) return base;
  vec3 col=mix(base,incoming,.65*(1.-smoothstep(0.,.78,distance(uv,vec2(.15,.90)))));
  return mix(col,tint,.12*(1.-smoothstep(0.,.72,distance(uv,vec2(.75,.10)))));
}
void main(){
  vec2 h=rect.zw*.5,p=local-h;
  float r=min(radius,min(h.x,h.y));
  vec2 q=abs(p)-h+vec2(r);
  float sdf=length(max(q,0.))+min(max(q.x,q.y),0.)-r;
  float inside=-sdf;
  float width=mix(4.,11.,strength);
  if(inside<0. || inside>width) discard;
  vec2 grad=length(max(q,0.))>.001 ? normalize(max(q,0.))*sign(p) :
    (q.x>q.y ? vec2(sign(p.x),0.) : vec2(0.,sign(p.y)));
  float t=clamp(1.-inside/width,0.,.996);
  vec3 N=normalize(vec3(grad*t,sqrt(1.-t*t)));
  vec3 ray=refract(vec3(0.,0.,-1.),N,1./1.5);
  vec2 at=rect.xy+local;
  vec2 delta=ray.xy*(8.+strength*44.+pressed*4.);
  vec3 col=wallpaper(at+delta);
  if(dispersion>.0){
    col.r=wallpaper(at+delta*(1.+dispersion*.15)).r;
    col.b=wallpaper(at+delta*(1.-dispersion*.15)).b;
  }
  vec2 d=(pointer-at)/max(100.,min(viewport.x,viewport.y)*.38);
  vec3 light=normalize(vec3(d*.65+vec2(-.6,-1.),1.45));
  float spec=pow(max(0.,dot(reflect(-light,N),vec3(0.,0.,1.))),20.);
  float fresnel=.04+.65*pow(1.-N.z,3.);
  col=mix(col,mix(tint,wallpaper(at+grad*width),adaptive*.25),.14);
  col=mix(col,vec3(.93,.97,1.),min(.85,fresnel+spec*.34));
  float alpha=smoothstep(0.,1.,inside)*smoothstep(0.,.25,t)*(.09+.48*t)*(.3+strength*.7);
  gl_FragColor=vec4(col*alpha,alpha);
}`;
