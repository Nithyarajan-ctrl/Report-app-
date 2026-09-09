class GroqManager {
  constructor(apiKey, geminiApiKey = "") {
    this.apiKey = apiKey;
    this.geminiApiKey = geminiApiKey;
    this.primaryModel = "llama-3.3-70b-versatile";
    this.backupModels = [
      "llama-3.1-70b-versatile",
      "mixtral-8x7b-32768",
      "gemma-2-9b-it"
    ];
    this.baseURL = "https://api.groq.com/openai/v1/chat/completions";
  }

  async fetchWithTimeout(url, options, timeoutMs = 25000) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
  }

  async chat(messages, maxTokens = 1200, temperature = 0) {
    let geminiError = null;
    if (this.geminiApiKey) {
      try {
        return await this.chatGemini(messages, maxTokens, temperature);
      } catch (error) {
        geminiError = error;
        console.warn("Gemini failed, trying Groq/local fallback:", error.message);
      }
    }

    if (!this.apiKey) {
      throw geminiError || new Error("No AI provider configured");
    }

    const models = [this.primaryModel, ...this.backupModels];
    
    for (const model of models) {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          console.log(`🤖 Trying model: ${model}, attempt: ${attempt + 1}`);
          
          const response = await this.fetchWithTimeout(this.baseURL, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${this.apiKey}`
            },
            body: JSON.stringify({
              model: model,
              messages: messages,
              max_tokens: maxTokens,
              temperature: temperature
            })
          });

          // Handle rate limit
          if (response.status === 429) {
            console.warn(`⚠️ Rate limit on ${model}, trying next...`);
            break; // Try next model
          }

          if (!response.ok) {
            const errorText = await response.text();
            console.error(`❌ HTTP ${response.status}:`, errorText.substring(0, 200));
            throw new Error(`HTTP ${response.status}`);
          }

          const data = await response.json();
          const content = data.choices?.[0]?.message?.content?.trim();
          
          if (!content) {
            throw new Error("Empty response from API");
          }

          console.log(`✅ Success with ${model}`);
          return content;
          
        } catch (error) {
          console.error(`❌ ${model} attempt ${attempt + 1} failed:`, error.message);
          
          // Wait before retry (exponential backoff)
          if (attempt < 2) {
            const delay = Math.pow(2, attempt) * 1000;
            console.log(`⏳ Waiting ${delay}ms before retry...`);
            await new Promise(resolve => setTimeout(resolve, delay));
          }
        }
      }
    }

    // Never invent FIR facts when the API is unavailable. The caller provides
    // a local extraction fallback and lets the citizen review the fields.
    throw new Error("AI service unavailable. Please review the locally extracted fields.");
  }

  async chatGemini(messages, maxTokens, temperature) {
    const systemMessage = messages.find((message) => message.role === "system");
    const contents = messages
      .filter((message) => message.role !== "system")
      .map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      }));

    const response = await this.fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${encodeURIComponent(this.geminiApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(systemMessage ? { systemInstruction: { parts: [{ text: systemMessage.content }] } } : {}),
          contents,
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
          },
        }),
      },
      25000
    );

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Gemini HTTP ${response.status}: ${detail.slice(0, 160)}`);
    }

    const data = await response.json();
    const content = data.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();
    if (!content) throw new Error("Gemini returned an empty response");
    return content;
  }

  getDemoResponse(messages) {
    const lastMessage = messages[messages.length - 1]?.content || "";
    
    // Check if this is correction or extraction
    if (lastMessage.includes("Fix this") || lastMessage.includes("correct")) {
      // Return corrected transcript
      const match = lastMessage.match(/"([^"]+)"/);
      const raw = match ? match[1] : lastMessage;
      return raw
        .replace(/Valeo cherry/gi, "Velachery")
        .replace(/Phonics Mall/gi, "Phoenix Mall");
    }
    
    // Return demo FIR extraction
    return JSON.stringify({
      complainantName: "Priya",
      complainantPhone: "9876543210",
      complainantAge: "24",
      complainantGender: "Female",
      incidentDate: "01/04/2026",
      incidentTime: "7:00 PM",
      incidentLocation: "Phoenix Mall, Velachery, Chennai",
      crimeType: "Chain Snatching",
      suspectDescription: "Male on bike, helmet, age 25-30",
      stolenItems: "Gold chain, 10 grams",
      weaponUsed: "",
      vehicleNumber: "",
      nearestLandmark: "Phoenix Mall",
      locationCity: "Chennai",
      ipcSections: ["392", "379"],
      ipcDetails: "Robbery and Theft"
    });
  }
}

export default GroqManager;
