export function createVoiceController({ Recognition, input, onState = () => {} }) {
  if (!Recognition) {
    return {
      supported: false,
      recognition: null,
      toggle() {
        onState('unavailable');
        return false;
      }
    };
  }

  const recognition = new Recognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.lang = 'en-US';
  let listening = false;
  let startingValue = '';

  recognition.onstart = () => {
    listening = true;
    startingValue = input.value.trim();
    onState('listening');
  };
  recognition.onresult = event => {
    let transcript = '';
    let final = false;
    for (let index = event.resultIndex; index < event.results.length; index += 1) {
      transcript += event.results[index][0].transcript;
      final ||= event.results[index].isFinal;
    }
    input.value = [startingValue, transcript.trim()].filter(Boolean).join(' ');
    input.focus();
    if (final) recognition.stop();
  };
  recognition.onerror = event => {
    listening = false;
    onState(event.error === 'not-allowed' || event.error === 'service-not-allowed' ? 'denied' : 'error');
  };
  recognition.onend = () => {
    listening = false;
    onState('idle');
  };

  return {
    supported: true,
    recognition,
    toggle() {
      if (listening) recognition.stop();
      else recognition.start();
      return true;
    }
  };
}
