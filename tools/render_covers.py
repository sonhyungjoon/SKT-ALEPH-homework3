"""Render the three original music-cover background illustrations from parametric meshes."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

OUT = Path(__file__).resolve().parent.parent / 'assets'
HERE = Path(__file__).resolve().parent
S = 1440
TAU = 2*np.pi
rng = np.random.default_rng(1203)

def normalized(x):
    return x / np.maximum(1e-8, np.linalg.norm(x, axis=-1, keepdims=True))

def rotation(a,b,c):
    a,b,c = np.deg2rad((a,b,c))
    rx=np.array([[1,0,0],[0,np.cos(a),-np.sin(a)],[0,np.sin(a),np.cos(a)]])
    ry=np.array([[np.cos(b),0,np.sin(b)],[0,1,0],[-np.sin(b),0,np.cos(b)]])
    rz=np.array([[np.cos(c),-np.sin(c),0],[np.sin(c),np.cos(c),0],[0,0,1]])
    return rz@ry@rx

def background(kind):
    lo,hi,glow={
        'lake':([5,10,31],[16,33,74],[9,14,34]),
        'dune':([29,13,13],[93,39,26],[25,12,4]),
        'forest':([12,25,21],[44,67,43],[8,21,13])
    }[kind]
    y,x=np.mgrid[0:S,0:S].astype(np.float32)/(S-1)
    glow1=np.exp(-((x-.73)**2/.32+(y-.62)**2/.26))
    glow2=np.exp(-((x-.87)**2/.30+(y-.91)**2/.045))
    bg=np.array(lo)[None,None,:]+(np.array(hi)-lo)[None,None,:]*glow1[:,:,None]+np.array(glow)[None,None,:]*glow2[:,:,None]
    grain=rng.normal(0,1.7,(S,S,1))
    return Image.fromarray(np.clip(bg+grain,0,255).astype(np.uint8))

def emit_mesh(mesh,base,kind,normals=None,extra=None):
    p0,p1,p2,p3=mesh[:-1,:-1],mesh[1:,:-1],mesh[1:,1:],mesh[:-1,1:]
    centers=(p0+p1+p2+p3)/4
    if normals is None:
        normals=normalized(np.cross((p1+p2-p0-p3)*.5,(p3+p2-p0-p1)*.5))
    else:
        normals=normalized(normals)
    # Double-sided, anodised surfaces reflect broad studio light panels.
    normals=normals*np.where(normals[:,:,2:3]<0,-1,1)
    nx,ny,nz=normals.transpose(2,0,1)
    eye=np.array([0,0,1])
    refl=2*normals*nz[:,:,None]-eye
    rx,ry,rz=refl.transpose(2,0,1)
    key=np.maximum(0,normals@normalized(np.array([-.48,.86,.56])))
    rim=np.maximum(0,1-nz)**2.1
    spec=np.exp(-((rx-.34+.35*ry)/.17)**2-((ry-.28)/1.25)**2)
    broad=np.exp(-((ry-.53-.16*rx)/.27)**2-((rx+.38)/1.25)**2)
    line=np.exp(-((rx+.58-.12*ry)/.065)**2-((ry+.33)/1.35)**2)
    f=.54*key+.34*np.maximum(0,ry)+.46*rim+.35*broad+.74*spec+.35*line
    dark,mid,light,peak={
        'lake':([5,12,50],[32,68,207],[22,188,251],[177,242,255]),
        'dune':([44,11,10],[179,57,23],[255,145,56],[255,233,178]),
        'forest':([15,30,20],[64,106,56],[187,216,128],[237,252,204])
    }[kind]
    stops=np.array([0,.48,.92,1.50])
    f=np.maximum(0,f*base)
    col=np.stack([np.interp(f,stops,[dark[i],mid[i],light[i],peak[i]]) for i in range(3)],axis=-1)
    if extra is not None: col=extra(col, centers)
    verts=np.stack([p0,p1,p2,p3],axis=2)
    return verts.reshape(-1,4,3),col.reshape(-1,3).clip(0,255).astype('uint8')

def sphere():
    # A resonant ridged envelope, formed from dozens of continuous phase bands.
    u,v=np.meshgrid(np.linspace(0,TAU,361),np.linspace(-np.pi/2+.003,np.pi/2-.003,409),indexing='ij')
    t=v+np.pi/2
    phi=u+.67*np.sin(2.18*v+.2)
    swell=1+.12*np.sin(3*phi+2.1*v)*np.cos(v)**1.7+.045*np.cos(5*phi-3*v)*np.cos(v)**2
    groove=.5+.5*np.cos(2*t*48+2.2*np.sin(2*phi+2*v)*np.cos(v)**1.3)
    rad=swell*(.974+.036*groove**1.6)
    X=rad*np.cos(v)*np.cos(phi)*1.07
    Y=rad*np.sin(v)*.96
    Z=rad*np.cos(v)*np.sin(phi)
    mesh=np.stack([X,Y,Z],axis=-1)@rotation(-10,8,-29).T
    g=.25*(groove[:-1,:-1]+groove[1:,1:]+groove[1:,:-1]+groove[:-1,1:])
    return [emit_mesh(mesh,.61+.48*g**.72,'lake')]

def disc(z,dx,dy,scale,rot,phase):
    u,v=np.meshgrid(np.linspace(0,TAU,405),np.linspace(.102,1,219),indexing='ij')
    r=v*(1+.022*np.sin(u*3+v))
    groove=.5+.5*np.cos(2*np.pi*v*47+np.cos(u*2+phase)*.14)
    zz=.12*np.sin(u*2+.4+phase)*v**1.8+.10*np.cos(u*3-2*v)*v**2+.013*groove
    pts=np.stack([r*np.cos(u),r*np.sin(u),zz],axis=-1)
    pts=(pts@rotation(*rot).T)*scale+[dx,dy,z]
    g=(groove[:-1,:-1]+groove[1:,1:])*.5
    return emit_mesh(pts,.71+.36*g, 'dune')

def ribbon():
    nt,nv=620,141
    u,v=np.meshgrid(np.linspace(0,TAU,nt),np.linspace(-1,1,nv),indexing='ij')
    def center(t):
        return np.stack([(2+.44*np.cos(3*t))*np.cos(2*t), (2+.44*np.cos(3*t))*np.sin(2*t),.98*np.sin(3*t)],axis=-1)
    p=center(u);tangent=normalized(center(u+.001)-center(u-.001))
    n=normalized(np.cross(tangent,np.ones_like(p)*[0,0,1]))
    b=normalized(np.cross(tangent,n))
    twist=.78*np.sin(3*u+.32)+.62*np.cos(2*u)+.42
    wide=n*np.cos(twist)[...,None]+b*np.sin(twist)[...,None]
    thick=normalized(np.cross(tangent,wide))
    g=.5+.5*np.cos(2*np.pi*v*8)
    pts=p+wide*(.565*v)[...,None]+thick*(.095*(1-v*v)+.014*g)[...,None]
    pts=pts@rotation(37,-9,-20).T*.47
    g=(g[:-1,:-1]+g[1:,1:])*.5
    return [emit_mesh(pts,.85+.16*g,'forest')]

def echo(im,kind):
    # Low-contrast secondary wavefronts carry the form over the frame edges.
    layer=Image.new('RGBA',im.size)
    dr=ImageDraw.Draw(layer)
    if kind=='lake':
        for i in range(9):
            p=np.linspace(0,TAU,750)
            xx=(1.13+i*.033)*np.cos(p)
            yy=(.255+i*.010)*np.sin(p)+.042*np.sin(3*p)
            a=np.deg2rad(-32)
            xs=(xx*np.cos(a)-yy*np.sin(a))*.48+.65
            ys=(xx*np.sin(a)+yy*np.cos(a))*.48+.65
            dr.line([tuple(q) for q in np.stack([xs*S,ys*S],axis=-1).astype(int)],fill=(77,108,206,20+3*i),width=1 if i<8 else 2)
    return Image.alpha_composite(im.convert('RGBA'),layer).convert('RGB')

def draw(kind,meshes,center,scale):
    im=echo(background(kind),kind)
    verts=np.concatenate([entry[0] for entry in meshes])
    colors=np.concatenate([entry[1] for entry in meshes])
    z=verts[:,:,2].mean(axis=1)
    sx=(center[0]+verts[:,:,0]*scale)*S
    sy=(center[1]-verts[:,:,1]*scale)*S
    xy=np.rint(np.stack([sx,sy],axis=-1)).astype(np.int32).reshape(-1,8)
    dr=ImageDraw.Draw(im)
    for idx in np.argsort(z):
        dr.polygon(xy[idx].tolist(),fill=tuple(colors[idx].tolist()))
    arr=np.array(im).astype(np.int16)
    film=rng.normal(0,1.9,(S,S,1)).astype(np.int16)
    im=Image.fromarray((arr+film).clip(0,255).astype('uint8'))
    dest=OUT/(kind+'.webp');tmp=dest.with_suffix('.tmp')
    im.save(tmp,format='WEBP',quality=90,method=5)
    tmp.rename(dest)
    print(dest,flush=True)

if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    draw('lake',sphere(),(.685,.646),.368)
    discs=[
        disc(-.39,-.08,.28,1.02,(53,-11,-36),.2),
        disc(.01,.05,-.07,1.08,(48,-16,-38),.8),
        disc(.38,.16,-.42,1.11,(47,-18,-38),1.35)]
    draw('dune',discs,(.624,.60),.408)
    draw('forest',ribbon(),(.645,.64),.356)
