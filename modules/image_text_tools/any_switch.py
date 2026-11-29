"""Type-preserving priority switch for standard ComfyUI connections."""
import re


class UniversalType(str):
    # Legacy ComfyUI uses inequality for socket validation; modern versions
    # recognize the wildcard directly. No conversion of the value is involved.
    def __ne__(self, other):
        return False


ANY = UniversalType('*')
_SLOT = re.compile(r'any_([0-9]+)\Z')


def slot_number(name):
    match = _SLOT.fullmatch(name) if isinstance(name, str) else None
    return int(match.group(1)) if match else 0


def socket_definition():
    return (ANY, {'forceInput': True, 'tooltip': 'Priority input. The first non-None value from top to bottom is forwarded unchanged.'})


class SwitchInputs(dict):
    """Expose two sockets in object_info; accept numbered dynamic sockets in prompts."""
    def __contains__(self, name):
        return slot_number(name) > 0

    def __getitem__(self, name):
        if name not in self:
            raise KeyError(name)
        return socket_definition()

    def get(self, name, default=None):
        return self[name] if name in self else default


class AnySwitch:
    CATEGORY = 'VicNodes/Image and Text Tools'
    DESCRIPTION = ('Forward the first available input in top-to-bottom order without changing its type or data. '
                   'Two inputs initially; extra sockets appear as needed. Use matching types across branches. '
                   'This is not a lazy execution gate.')
    RETURN_TYPES = (ANY,)
    RETURN_NAMES = ('*',)
    OUTPUT_TOOLTIPS = ('The first available value, forwarded unchanged. The displayed socket type follows the connected data type.',)
    FUNCTION = 'switch'

    @classmethod
    def INPUT_TYPES(cls):
        return {'required': {}, 'optional': SwitchInputs({
            'any_01': socket_definition(), 'any_02': socket_definition(),
        })}

    def switch(self, **kwargs):
        for name in sorted((name for name in kwargs if slot_number(name)), key=slot_number):
            value = kwargs[name]
            if value is None:
                continue
            # rgthree-style empty context dictionaries are unavailable. Ordinary
            # false, zero, empty text and tensors are valid data, not absent values.
            if isinstance(value, dict) and 'model' in value and 'clip' in value and all(v is None for v in value.values()):
                continue
            return (value,)
        return (None,)
