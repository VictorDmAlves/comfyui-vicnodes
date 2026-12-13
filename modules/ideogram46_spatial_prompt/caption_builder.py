"""Pure, deterministic Ideogram 4.6 TXT2IMG caption construction."""
import json
import math
import re

DEFAULT_STATE = '{"version":1,"global_prompt":"","background":"","style":{"mode":"none"},"elements":[]}'


def string(value, path):
    if not isinstance(value, str):
        raise ValueError(f'{path}: expected string')
    return value


def palette(value, limit, path):
    if not isinstance(value, list) or len(value) > limit:
        raise ValueError(f'{path}: expected at most {limit} colors')
    result = []
    for color in value:
        if not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color):
            raise ValueError(f'{path}: use #RRGGBB colors')
        result.append(color.upper())
    return result


def bbox(rect):
    if not isinstance(rect, list) or len(rect) != 4 or any(type(v) not in (int, float) or not math.isfinite(v) for v in rect):
        raise ValueError('Region must have four finite coordinates')
    x, y, w, h = rect
    if min(x, y) < 0 or min(w, h) <= 0 or x+w > 1.00000001 or y+h > 1.00000001:
        raise ValueError('Region must be inside the canvas and have positive area')
    quant = lambda v: min(1000, max(0, math.floor(v * 1000 + .5)))
    a, b, c, d = map(quant, (y, x, y+h, x+w))
    a, b = min(a,999), min(b,999)
    return [a, b, max(a+1,c), max(b+1,d)]


def build_caption(state, external=''):
    if isinstance(state, str):
        state = json.loads(state or DEFAULT_STATE)
    if not isinstance(state, dict) or state.get('version',1) != 1:
        raise ValueError('Unsupported editor state')
    out = {}
    # Connected external text is appended, not treated as a JSON object.
    global_text = '\n'.join(s.strip() for s in (string(state.get('global_prompt',''),'global_prompt'),string(external,'external prompt')) if s.strip())
    if global_text:
        out['high_level_description'] = global_text
    s = state.get('style',{})
    if not isinstance(s,dict):
        raise ValueError('Invalid style')
    mode = s.get('mode','none')
    if mode not in ('none','photo','art'):
        raise ValueError('Invalid style mode')
    if mode != 'none':
        style = {k:string(s.get(k,''),k) for k in ('aesthetics','lighting')}
        if mode == 'photo':
            style.update(photo=string(s.get('photo',''),'photo'),medium='photograph')
        else:
            style.update(medium=string(s.get('medium','') or 'illustration','medium'),art_style=string(s.get('art_style',''),'art_style'))
        colors = palette(s.get('color_palette',[]),16,'Global palette')
        if colors: style['color_palette'] = colors
        out['style_description'] = style
    elements = state.get('elements',[])
    if not isinstance(elements,list): raise ValueError('Invalid elements list')
    items = []
    for i, e in enumerate(elements):
        if not isinstance(e,dict) or e.get('type') not in ('obj','text'):
            raise ValueError(f'Element {i+1}: invalid type')
        item = {'type':e['type']}
        if e.get('rect') is not None: item['bbox'] = bbox(e['rect'])
        if e['type']=='text':
            item['text'] = string(e.get('text',''),f'Element {i+1} text')
            if not item['text'].strip(): raise ValueError(f'Element {i+1}: literal text is empty')
        item['desc'] = string(e.get('desc',''),f'Element {i+1} description')
        if e['type']=='obj' and not item['desc'].strip(): raise ValueError(f'Element {i+1}: object description is empty')
        colors = palette(e.get('color_palette',[]),5,f'Element {i+1} palette')
        if colors: item['color_palette'] = colors
        items.append(item)
    out['compositional_deconstruction'] = {'background':string(state.get('background',''),'background'),'elements':items}
    return out


def serialize(state, external=''):
    return json.dumps(build_caption(state, external), ensure_ascii=False, separators=(',', ':'), allow_nan=False)
