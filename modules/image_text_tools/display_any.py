"""Read-only text inspection for arbitrary ComfyUI values."""
import json

import numpy as np
import torch

from .any_switch import ANY

MAX_TEXT = 250_000
MAX_ITEMS = 500
MAX_DEPTH = 8


def _limit(text, size=MAX_TEXT):
    if len(text) <= size:
        return text
    marker = '\n[Display truncated]'
    return text[:max(0, size - len(marker))] + marker


def _normalize(value):
    """Prepare bounded, JSON-friendly summaries without copying tensor data."""
    if isinstance(value, torch.Tensor):
        return f'Tensor(shape={list(value.shape)}, dtype={value.dtype}, device={value.device})'
    if isinstance(value, np.ndarray):
        return f'ndarray(shape={list(value.shape)}, dtype={value.dtype})'
    if isinstance(value, str):
        return _limit(value, 20_000)
    if value is None or isinstance(value, (bool, int, float)):
        return value
    # Avoid dumping huge model representations; the class name still identifies it.
    if isinstance(value, torch.nn.Module):
        return f'<{type(value).__module__}.{type(value).__qualname__}>'
    try:
        return f'<{type(value).__module__}.{type(value).__qualname__}>'
    except Exception:
        return f'<{type(value).__name__}: representation unavailable>'


def format_value(value):
    if isinstance(value, str):
        return _limit(value)
    if value is None or isinstance(value, (bool, int, float)):
        return str(value)
    try:
        # Bound recursive expansion globally, not just per container.
        # Use a shared traversal budget for nested containers.
        normalized = _normalize_bounded(value)
        return _limit(normalized if isinstance(normalized, str) else json.dumps(normalized, ensure_ascii=False, indent=2))
    except Exception:
        return f'<{type(value).__name__}: representation unavailable>'


def _normalize_bounded(value):
    budget = [1000]
    chars = [MAX_TEXT // 2]
    seen = set()
    from itertools import islice

    def visit(v, depth=0):
        if budget[0] <= 0 or chars[0] <= 0:
            return '[Display limit reached]'
        budget[0] -= 1
        if not isinstance(v, (dict, list, tuple)):
            result = _normalize(v)
            if isinstance(result, str):
                result = _limit(result, chars[0])
                chars[0] -= len(result)
            return result
        if depth >= MAX_DEPTH:
            return '[Maximum nesting depth reached]'
        if id(v) in seen:
            return '[Circular reference]'
        seen.add(id(v))
        try:
            if isinstance(v, dict):
                result = {}
                for k, item in islice(v.items(), 30):
                    if budget[0] <= 0 or chars[0] <= 0:
                        result['[Display limit reached]'] = True
                        break
                    key = k[:500] if isinstance(k, str) else (str(k) if type(k) in (int, float, bool, type(None)) else type(k).__name__)
                    chars[0] -= len(key)
                    result[key] = visit(item, depth + 1)
                if len(v) > 30:
                    result['[More entries]'] = len(v) - 30
                return result
            result = []
            for item in islice(v, 30):
                if budget[0] <= 0 or chars[0] <= 0:
                    result.append('[Display limit reached]')
                    break
                result.append(visit(item, depth + 1))
            if len(v) > 30:
                result.append(f'[{len(v) - 30} more entries]')
            return result
        finally:
            seen.remove(id(v))
    return visit(value)


class DisplayAny:
    CATEGORY = 'VicNodes/Image and Text Tools'
    DESCRIPTION = ('Inspect any connected value as read-only text. Multiple list items are shown in order; '
                   'images, masks and latents show tensor information rather than a visual preview.')
    RETURN_TYPES = ()
    FUNCTION = 'display'
    OUTPUT_NODE = True
    INPUT_IS_LIST = True

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {'source': (ANY, {'forceInput': True, 'tooltip': 'Any ComfyUI value or list. Displays text, numbers, structured values or tensor summaries without modifying the source.'})}}

    def display(self, source):
        values = source if isinstance(source, list) else [source]
        if not values:
            text = '[Empty list]'
        elif len(values) == 1:
            text = format_value(values[0])
        else:
            chunks = [f'{len(values)} items']
            remaining = MAX_TEXT - len(chunks[0])
            for index, value in enumerate(values[:MAX_ITEMS], 1):
                header = f'\n\n[{index}/{len(values)}]\n'
                part = format_value(value)
                if len(header) + len(part) > remaining:
                    chunks.append(_limit(header + part, remaining))
                    break
                chunks.extend((header, part))
                remaining -= len(header) + len(part)
            else:
                if len(values) > MAX_ITEMS:
                    chunks.append(f'\n\n[{len(values) - MAX_ITEMS} more items not shown]')
            text = _limit(''.join(chunks))
        return {'ui': {'text': [text]}}
