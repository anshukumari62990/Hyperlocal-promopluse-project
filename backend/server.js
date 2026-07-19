const express = require('express');
const path = require('path');
const dotenv = require('dotenv');
const { generateCampaignMessages } = require('./services/openaiService');
const { initializeSheet, appendWorkflowStatus, exportAudienceSegments } = require('./services/googleSheetsService');
const { fetchAudienceRecords, mapFormDataToAirtable, upsertAudienceRecord } = require('./services/airtableService');
const { detectLanguage } = require('./services/languageService');
const config = require('./config/config');

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

// Simple helper to extract info from brief for realistic mock responses
function parseBrief(brief) {
  const discountMatch = brief.match(/(\d+)\s*%/);
  const discount = discountMatch ? `${discountMatch[1]}%` : '25%';
  
  // Basic heuristics for product detection
  let product = 'Ghee';
  if (brief.toLowerCase().includes('ghee')) product = 'देसी घी (Cow Ghee)';
  else if (brief.toLowerCase().includes('milk')) product = 'ताज़ा दूध (Fresh Milk)';
  else if (brief.toLowerCase().includes('oil')) product = 'सरसों तेल (Mustard Oil)';
  else if (brief.toLowerCase().includes('soap')) product = 'साबुन (Soap)';
  else if (brief.toLowerCase().includes('tea')) product = 'चाय पत्ती (Premium Tea)';
  else if (brief.toLowerCase().includes('atta') || brief.toLowerCase().includes('flour')) product = 'आटा (Fresh Atta)';
  
  let brand = 'कृष्णा डेयरी (Krishna Dairy)';
  if (brief.toLowerCase().includes('dairy')) brand = 'कृष्णा डेयरी (Krishna Dairy)';
  else if (brief.toLowerCase().includes('patanjali')) brand = 'पतंजलि (Patanjali)';
  else if (brief.toLowerCase().includes('tata')) brand = 'टाटा (Tata)';
  else if (brief.toLowerCase().includes('fortune')) brand = 'फॉर्च्यून (Fortune)';

  return { discount, product, brand };
}

// Mock vernacular content generator as fallback
function generateMockVariants(brief, language, campaignType, count = 3) {
  const { discount, product, brand } = parseBrief(brief);
  
  const mockTemplates = {
    hindi: {
      offer: [
        `नमस्ते! {{name}}, इस वीकेंड ${brand} से शुद्ध ${product} खरीदें और पाएं सीधे ${discount} की छूट! ऑफर सीमित समय के लिए है। अभी ऑर्डर करने के लिए हाँ (YES) लिखकर उत्तर दें!`,
        `खुशखबरी {{name}}! ${brand} लाया है 100% शुद्ध ${product} सीधे आपके घर। अभी खरीदें और ${discount} बचाएं! लाभ उठाने के लिए यहाँ क्लिक करें!`,
        `${brand} का शुद्ध देसी ${product}, अब आपके बजट में! {{name}}, केवल इस शनिवार और रविवार को ${discount} की बड़ी बचत पाएं। स्टॉक सीमित है! तुरंत ऑर्डर करने के लिए YES लिखें।`,
        `क्या आप शुद्धता की तलाश में हैं? {{name}}, ${brand} का ${product} घर लाएं और ${discount} की विशेष छूट पाएं। आज ही ऑर्डर करें!`,
        `त्यौहार की शुरुआत ${brand} के साथ! {{name}}, ${product} की खरीद पर पाएं ${discount} ऑफ। यह मौका हाथ से न जाने दें! Reply YES.`
      ],
      product_launch: [
        `नमस्ते {{name}}! ${brand} गर्व से पेश करता है अपना नया ${product}! अब आपके नजदीकी स्टोर्स में उपलब्ध। शुद्धता और स्वाद का नया अनुभव। आज ही आज़माएं और अपनी प्रतिक्रिया साझा करें!`,
        `नया उत्पाद लॉन्च! {{name}}, ${brand} का नया ${product} अब बाजार में आ गया है। इसे पहली बार खरीदने पर विशेष उपहार पाएं। अभी ऑर्डर करने के लिए यहाँ क्लिक करें!`,
        `पेश है नया ${brand} ${product}! {{name}}, स्वास्थ्य और ताजगी से भरपूर यह उत्पाद अब आपके परिवार के लिए तैयार है। आज ही अपने नजदीकी स्टोर से खरीदें!`
      ]
    },
    tamil: {
      offer: [
        `வணக்கம் {{name}}! இந்த வார இறுதியில் ${brand}-ல் தூய ${product} வாங்கும்போது ${discount} நேரடி தள்ளுபடி பெறுங்கள்! சலுகை வரையறுக்கப்பட்ட காலத்திற்கே. ஆர்டர் செய்ய YES என பதிலளிக்கவும்!`,
        `மகிழ்ச்சியான செய்தி {{name}}! ${brand} வழங்கும் 100% தூய ${product} இப்போது ${discount} தள்ளுபடியுடன் உங்கள் இல்லம் தேடி வருகிறது. இந்த சலுகையை உடனே பெற இங்கே கிளிக் செய்யவும்!`,
        `உங்கள் பட்ஜெட்டுக்கு ஏற்ற தூய ${brand} ${product}! {{name}}, இந்த சனிக்கிழமை மற்றும் ஞாயிற்றுக்கிழமை மட்டும் ${discount} சேமிப்பு பெறுங்கள். உடனே ஆர்டர் செய்ய YES என டைப் செய்யவும்!`
      ],
      product_launch: [
        `வணக்கம் {{name}}! ${brand} தனது புதிய தயாரிப்பான ${product}-ஐ அறிமுகப்படுத்துவதில் பெருமிதம் கொள்கிறது! இப்போது உங்கள் அருகில் உள்ள கடைகளில் கிடைக்கும். உடனே வாங்கி மகிழுங்கள்!`,
        `புதிய அறிமுகம்! {{name}}, ${brand} நிறுவனத்தின் புதிய ${product} இப்போது சந்தையில். முதல் வாங்குதலில் சிறப்பு பரிசு பெற இங்கே கிளிக் செய்க!`
      ]
    },
    telugu: {
      offer: [
        `నమస్కారం {{name}}! ఈ వారాంతంలో ${brand} నుండి స్వచ్ఛమైన ${product} కొనుగోలుపై ${discount} తగ్గింపు పొందండి! త్వరపడండి, ఆఫర్ పరిమిత కాలం మాత్రమే. ఆర్డర్ చేయడానికి YES అని రిప్లై ఇవ్వండి!`,
        `శుభవార్త {{name}}! ${brand} వారి 100% స్వచ్ఛమైన ${product} ఇప్పుడు ${discount} తగ్గింపు ధరతో లభిస్తోంది. ఈ ఆఫర్ పొందడానికి ఇప్పుడే ఇక్కడ క్లిక్ చేయండి!`,
        `${brand} స్వచ్ఛమైన ${product}, ఇప్పుడు మీ బడ్జెట్ లోనే! {{name}}, శని, ఆదివారాల్లో మాత్రమే లభించే ఈ ${discount} ఆఫర్ ని వదులుకోకండి. ఆర్డర్ కు YES అని టైప్ చేయండి!`
      ],
      product_launch: [
        `నమస్కారం {{name}}! ${brand} గర్వంగా సమర్పిస్తున్న సరికొత్త ${product}! మీ సమీప దుకాణాల్లో అందుబాటులో ఉంది. ఈరోజే కొనుగోలు చేసి రుచి చూడండి!`,
        `సరికొత్త లాంచ్! {{name}}, ${brand} నుండి వచ్చిన సరికొత్త ${product} ఇప్పుడు మార్కెట్లోకి వచ్చింది. ప్రత్యేక ప్రారంభ ఆఫర్ల కోసం ఇక్కడ క్లిక్ చేయండి!`
      ]
    },
    kannada: {
      offer: [
        `ನಮಸ್ಕಾರ {{name}}! ಈ ವಾರಾಂತ್ಯದಲ್ಲಿ ${brand} ಇಂದ ಶುದ್ಧ ${product} ಖರೀದಿಸಿ ಮತ್ತು ${discount} ನೇರ ರಿಯಾಯಿತಿ ಪಡೆಯಿರಿ! ಆಫರ್ ಸೀಮಿತ ಅವಧಿಗೆ ಮಾತ್ರ. ಆರ್ಡರ್ ಮಾಡಲು YES ಎಂದು ಉತ್ತರಿಸಿ!`,
        `ಶುಭ ಸುದ್ದಿ {{name}}! ${brand} ಇಂದ 100% ಶುದ್ಧ ${product} ಈಗ ${discount} ರಿಯಾಯಿತಿಯೊಂದಿಗೆ ನಿಮ್ಮ ಮನೆಬಾಗಿಲಿಗೆ. ಆಫರ್ ಪಡೆಯಲು ಇಲ್ಲಿ ಕ್ಲಿಕ್ ಮಾಡಿ!`,
        `ನಿಮ್ಮ ಬಜೆಟ್ ಸ್ನೇಹಿ ${brand} ${product}! {{name}}, ಈ ಶನಿವಾರ ಮತ್ತು ಭಾನುವಾರ ಮಾತ್ರ ${discount} ಭಾರಿ ಉಳಿತಾಯ ಪಡೆಯಿರಿ. ತಕ್ಷಣ ಆರ್ಡರ್ ಮಾಡಲು YES ಎಂದು ಟೈಪ್ ಮಾಡಿ!`
      ],
      product_launch: [
        `ನಮಸ್ಕಾರ {{name}}! ${brand} ಹೆಮ್ಮೆಯಿಂದ ಪರಿಚಯಿಸುತ್ತಿದೆ ತನ್ನ ಹೊಸ ${product}! ಈಗ ನಿಮ್ಮ ಹತ್ತಿರದ ಅಂಗಡಿಗಳಲ್ಲಿ ಲಭ್ಯವಿದೆ. ಇಂದೇ ಖರೀದಿಸಿ ಹೊಸ ಅನುಭವ ಪಡೆಯಿರಿ!`,
        `ಹೊಸ ಉತ್ಪನ್ನ ಲಾಂಚ್! {{name}}, ${brand} ನ ಹೊಸ ${product} ಈಗ ಮಾರುಕಟ್ಟೆಯಲ್ಲಿ ಲಭ್ಯ. ಮೊದಲ ಖರೀದಿಯ ವಿಶೇಷ ಕೊಡುಗೆಗಳಿಗಾಗಿ ಇಲ್ಲಿ ಕ್ಲಿಕ್ ಮಾಡಿ!`
      ]
    },
    bengali: {
      offer: [
        `নমস্কার {{name}}! এই উইকএন্ডে ${brand} থেকে খাঁটি ${product} কিনে পান সরাসরি ${discount} ছাড়! অফার সীমিত সময়ের জন্য। এখনই অর্ডার করতে YES লিখে রিপ্লাই করুন!`,
        `খুশির খবর {{name}}! ${brand} নিয়ে এলো ১০০% খাঁটি ${product} সরাসরি আপনার বাড়িতে। এখনই কিনুন এবং ${discount} সাশ্রয় করুন! অফারটি পেতে এখানে ক্লিক করুন!`,
        `${brand} এর খাঁটি ${product} এখন আপনার বাজেটে! {{name}}, এই শনি ও রবিবার পান ${discount} এর বিপুল ছাড়। স্টক সীমিত! এখনই অর্ডার করতে YES লিখুন।`
      ],
      product_launch: [
        `নমস্কার {{name}}! ${brand} গর্বের সাথে বাজারে নিয়ে এলো নতুন ${product}! এখন আপনার নিকটবর্তী সমস্ত দোকানে পাওয়া যাচ্ছে। আজই ট্রাই করুন!`,
        `নতুন লঞ্চ! {{name}}, ${brand} এর নতুন ${product} এখন বাজারে উপলব্ধ। প্রথম কেনাকাটায় আকর্ষণীয় গিফট পেতে এখানে ক্লিক করুন!`
      ]
    }
  };

  const langKey = language.toLowerCase();
  const selectedLangTemplates = mockTemplates[langKey] || mockTemplates['hindi'];
  const typeTemplates = selectedLangTemplates[campaignType] || selectedLangTemplates['offer'];

  const results = [];
  for (let i = 0; i < count; i++) {
    const text = typeTemplates[i % typeTemplates.length];
    results.push({
      variantId: i + 1,
      text: text
    });
  }
  return results;
}

// Generate variants endpoint
app.post('/api/generate', async (req, res) => {
  const { brief, language, campaignType, count } = req.body;

  if (!brief || !language || !campaignType) {
    return res.status(400).json({ error: 'Missing required parameters: brief, language, campaignType' });
  }

  const apiKey = config.openai.apiKey;
  const isDummyKey = !apiKey || apiKey.startsWith('your_openai_api_key');

  if (isDummyKey) {
    console.log(`[SERVER]: Using mock generator because OPENAI_API_KEY is not configured.`);
    const mockVariants = generateMockVariants(brief, language, campaignType, count);
    return res.json({ variants: mockVariants, source: 'mock_fallback' });
  }

  try {
    const variants = await generateCampaignMessages(brief, language, campaignType, { count });
    res.json({ variants, source: 'openai_api' });
  } catch (error) {
    console.error('[SERVER ERROR]: OpenAI generation failed, falling back to mock generator.', error.message);
    const mockVariants = generateMockVariants(brief, language, campaignType, count);
    res.json({ variants: mockVariants, source: 'mock_error_fallback', error: error.message });
  }
});

// Approve variant endpoint
app.post('/api/approve', (req, res) => {
  const { variantId, text, language, campaignType, brief } = req.body;
  
  if (!text) {
    return res.status(400).json({ error: 'Message text is required for approval.' });
  }

  console.log(`[APPROVAL LOG]: Approved Variant #${variantId} for campaign in ${language}: "${brief.substring(0, 30)}..."`);
  console.log(`[APPROVED MESSAGE]: ${text}`);

  res.json({
    success: true,
    message: 'Campaign message approved successfully!',
    approvedData: {
      variantId,
      text,
      language,
      campaignType,
      approvedAt: new Date().toISOString()
    }
  });
});

// Log status endpoint
app.post('/api/status', async (req, res) => {
  const { runId, status, timestamp, errorMessage, spreadsheetId, sheetTitle } = req.body;

  if (!runId || !status) {
    return res.status(400).json({ error: 'Missing required parameters: runId and status are mandatory.' });
  }

  const targetSpreadsheetId = spreadsheetId || config.google.spreadsheetId;
  const targetSheetTitle = sheetTitle || 'Workflow Status';

  try {
    // 1. Ensure sheet exists and is formatted
    await initializeSheet(targetSpreadsheetId, targetSheetTitle);

    // 2. Append the status run log
    const result = await appendWorkflowStatus(targetSpreadsheetId, {
      runId,
      status,
      timestamp,
      errorMessage
    }, targetSheetTitle);

    res.json({
      success: true,
      message: 'Status logged successfully to Google Sheets',
      data: result
    });
  } catch (error) {
    console.error('[STATUS LOG ERROR]: Failed to write status to Google Sheets:', error.message);
    res.status(500).json({
      error: 'Failed to write status to Google Sheets',
      details: error.message
    });
  }
});

// Export audience segments endpoint
app.post('/api/export', async (req, res) => {
  const { spreadsheetId } = req.body;
  const targetSpreadsheetId = spreadsheetId || config.google.spreadsheetId;

  if (!targetSpreadsheetId) {
    return res.status(400).json({ error: 'Spreadsheet ID is required but not configured or provided.' });
  }

  try {
    console.log('[EXPORT ENGINE]: Fetching audience records from Airtable...');
    const records = await fetchAudienceRecords();

    console.log(`[EXPORT ENGINE]: Exporting ${records.length} records to Google Sheet: ${targetSpreadsheetId}...`);
    const result = await exportAudienceSegments(targetSpreadsheetId, records);

    res.json({
      success: true,
      message: 'Audience segments exported successfully to Google Sheets!',
      data: result
    });
  } catch (error) {
    console.error('[EXPORT ENGINE ERROR]: Export workflow failed:', error.message);
    res.status(500).json({
      error: 'Failed to export audience segments',
      details: error.message
    });
  }
});

// Feedback Ingestion Endpoint (Triggered by n8n or manual post)
app.post('/api/ingest-feedback', async (req, res) => {
  const rawData = req.body;

  if (!rawData.phone) {
    return res.status(400).json({ error: 'Phone number is required for feedback ingestion.' });
  }

  try {
    // 1. Map raw form fields to standardized Airtable fields
    const mappedFields = mapFormDataToAirtable(rawData);

    // 2. Perform Automatic Language Detection on the feedback text
    const feedbackText = mappedFields.Notes;
    let detectedLang = rawData.language;

    if (feedbackText && feedbackText.trim() !== '') {
      console.log(`[INGEST ENGINE]: Detecting language for feedback: "${feedbackText.substring(0, 30)}..."`);
      detectedLang = await detectLanguage(feedbackText);
      console.log(`[INGEST ENGINE]: Detected language: ${detectedLang}`);
    }

    if (detectedLang && detectedLang !== 'Unknown') {
      mappedFields.Language = detectedLang;
    }

    // 3. Upsert the record in Airtable (Deduplication based on Phone)
    console.log(`[INGEST ENGINE]: Upserting record in Airtable for Phone: ${mappedFields.Phone}...`);
    const upsertResult = await upsertAudienceRecord(mappedFields);

    res.json({
      success: true,
      message: 'Feedback ingested and audience record upserted successfully!',
      detectedLanguage: detectedLang,
      data: upsertResult
    });
  } catch (error) {
    console.error('[INGEST ENGINE ERROR]: Feedback ingestion workflow failed:', error.message);
    res.status(500).json({
      error: 'Failed to ingest feedback and update audience records',
      details: error.message
    });
  }
});

// Serve UI index
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend', 'index.html'));
});

let server;
if (require.main === module) {
  server = app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
  });
}

module.exports = { app, server };
