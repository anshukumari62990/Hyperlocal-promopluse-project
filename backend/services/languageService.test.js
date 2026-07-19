const assert = require('assert');
const config = require('../config/config');
const languageService = require('./languageService');
const { openai } = require('./openaiService');

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

// Validation Test Set (20 sentences, 5 per language)
const validationSet = [
  // English
  { text: "Hello, I would like to purchase some milk today.", expected: "English" },
  { text: "Great deal on cow ghee, highly recommended!", expected: "English" },
  { text: "The service was fast and friendly, thanks.", expected: "English" },
  { text: "Can you send the delivery status update?", expected: "English" },
  { text: "This is a test feedback message.", expected: "English" },
  // Hindi
  { text: "नमस्ते, मुझे आज दूध खरीदना है।", expected: "Hindi" },
  { text: "गाय के घी पर बहुत बढ़िया ऑफर है, जरूर खरीदें!", expected: "Hindi" },
  { text: "सर्विस बहुत तेज़ और अच्छी थी, धन्यवाद।", expected: "Hindi" },
  { text: "क्या आप डिलीवरी का स्टेटस भेज सकते हैं?", expected: "Hindi" },
  { text: "यह एक फीडबैक मैसेज है।", expected: "Hindi" },
  // Tamil
  { text: "வணக்கம், நான் இன்று பால் வாங்க விரும்புகிறேன்.", expected: "Tamil" },
  { text: "பசு நெய் மீதான சிறந்த தள்ளுபடி, மிகவும் பரிந்துரைக்கப்படுகிறது!", expected: "Tamil" },
  { text: "சேவை மிக வேகமாகவும் சிறப்பாகவும் இருந்தது, நன்றி.", expected: "Tamil" },
  { text: "விநியோக நிலை அறிவிப்பை அனுப்ப முடியுமா?", expected: "Tamil" },
  { text: "இது ஒரு சோதனை கருத்து செய்தி.", expected: "Tamil" },
  // Telugu
  { text: "నమస్కారం, నేను ఈ రోజు పాలు కొనాలనుకుంటున్నాను.", expected: "Telugu" },
  { text: "ఆవు నెయ్యి పై అద్భుతమైన ఆఫర్, తప్పక కొనండి!", expected: "Telugu" },
  { text: "సేవ చాలా వేగంగా మరియు స్నేహపూర్వకంగా ఉంది, ధన్యవాదాలు.", expected: "Telugu" },
  { text: "డెలివరీ స్థితిని అప్‌డేట్ చేయగలరా?", expected: "Telugu" },
  { text: "ఇది ఒక ఫీడ్‌బ్యాక్ సందేశం.", expected: "Telugu" }
];

test('Heuristic fallback classifier should classify validation sentences with >90% accuracy', async () => {
  // Force fallback classifier by making API key dummy
  const originalApiKey = config.openai.apiKey;
  config.openai.apiKey = 'your_openai_api_key_placeholder';

  try {
    let correct = 0;
    for (const item of validationSet) {
      const detected = await languageService.detectLanguage(item.text);
      if (detected === item.expected) {
        correct++;
      } else {
        console.log(`Failed classification: Text="${item.text}" Expected="${item.expected}" Got="${detected}"`);
      }
    }

    const accuracy = correct / validationSet.length;
    console.log(`[HEURISTIC CLASSIFIER ACCURACY]: ${(accuracy * 100).toFixed(2)}% (${correct}/${validationSet.length})`);
    
    assert.ok(accuracy > 0.90, `Heuristic classifier accuracy was ${accuracy * 100}%, which is below the 90% threshold.`);
  } finally {
    config.openai.apiKey = originalApiKey;
  }
});

test('detectLanguage should return Unknown on empty or invalid inputs', async () => {
  assert.strictEqual(await languageService.detectLanguage(''), 'Unknown');
  assert.strictEqual(await languageService.detectLanguage(null), 'Unknown');
  assert.strictEqual(await languageService.detectLanguage(undefined), 'Unknown');
});

test('OpenAI classifier path should successfully call OpenAI API and return matched language', async () => {
  // Enable OpenAI path by setting non-dummy key
  const originalApiKey = config.openai.apiKey;
  config.openai.apiKey = 'valid-test-key';

  const originalChatCreate = openai.chat.completions.create;
  let apiCalled = false;

  openai.chat.completions.create = async (params) => {
    apiCalled = true;
    assert.strictEqual(params.model, 'gpt-4o-mini');
    return {
      choices: [
        {
          message: {
            content: JSON.stringify({ language: 'Tamil' })
          }
        }
      ]
    };
  };

  try {
    const result = await languageService.detectLanguage("வணக்கம்");
    assert.strictEqual(result, 'Tamil');
    assert.strictEqual(apiCalled, true);
  } finally {
    config.openai.apiKey = originalApiKey;
    openai.chat.completions.create = originalChatCreate;
  }
});

// Run all tests
async function runTests() {
  console.log('Running Language Detection Service Unit Tests...');
  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    try {
      await t.fn();
      console.log(`✓ ${t.name}`);
      passed++;
    } catch (err) {
      console.error(`✗ ${t.name}`);
      console.error(err);
      failed++;
    }
  }

  console.log(`\nTest results: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

if (require.main === module) {
  runTests();
}
