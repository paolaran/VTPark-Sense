#include <WiFi.h>
#include <HTTPClient.h>
#include "DHT.h"
#include <ESP32Servo.h>

#define DHTPIN 15
#define DHTTYPE DHT11
DHT dht(DHTPIN, DHTTYPE);

int sensorPhotoresistor1 = 34;
int sensorPhotoresistor2 = 35;
int sensorPhotoresistor3 = 32;
int sensorTouch = 27;
const int trigPin = 26;
const int echoPin = 25;
const int servoPin = 14;
Servo myservo;

const char* ssid = "iPhone Vladi"; // WiFi SSID
const char* pass = "vladi123";  // WiFi password
//related to Raspberry Pi (server)
String serverName = "http://172.20.10.4:9000/";

//Variables
int counter = 0;
const int pos_close = 15;
const int pos_open = 95;

float value_humidity = 0;
float value_temperature = 0;
int value_photoresistor1 = 0;
int value_photoresistor2 = 0;
int value_photoresistor3 = 0;
int value_touch = 0;
long duration = 0;
float distance = 0;

//Serial setup function
static void Serial_setup()
{
  Serial.begin(115200);
  Serial.println("Serial communication is connected."); // A separation line just for nice visualization
}

//WiFi setup function
static void WiFi_setup()
{
  Serial.print("This device is connecting to WiFi ...");
  WiFi.begin(ssid, pass);
  //Tries until it's connected
  while( WiFi.status() != WL_CONNECTED) {
    delay(500);
  }
  Serial.print("This device is connected to WiFi with IP address: ");
  Serial.println(WiFi.localIP());
}

void setup()
{
  Serial_setup();
  WiFi_setup();
  dht.begin();
  pinMode(trigPin, OUTPUT);
  pinMode(echoPin, INPUT);
  pinMode(sensorTouch, INPUT);
  myservo.attach(servoPin);
  myservo.write(pos_close);
}

void loop() {
  value_humidity = dht.readHumidity();
  value_temperature = dht.readTemperature();
  Serial.print("Temp: ");
  Serial.print(value_temperature);
  Serial.print(" °C | Humidity: ");
  Serial.print(value_humidity);
  Serial.println(" %");

  value_photoresistor1 = analogRead(sensorPhotoresistor1);
  value_photoresistor2 = analogRead(sensorPhotoresistor2);
  value_photoresistor3 = analogRead(sensorPhotoresistor3);
  Serial.print("Photoresistance 1: ");
  Serial.println(value_photoresistor1, DEC);
  Serial.print("Photoresistance 2: ");
  Serial.println(value_photoresistor2, DEC);
  Serial.print("Photoresistance 3: ");
  Serial.println(value_photoresistor3, DEC);

  value_touch = digitalRead(sensorTouch);
  Serial.print("Touch: ");
  Serial.println(value_touch, DEC);

  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);

  duration = pulseIn(echoPin, HIGH, 30000);
  distance = (duration*.0343)/2;
  Serial.print("Distance: ");
  Serial.print(distance);
  Serial.println(" cm");

  counter++;

  //Check WiFi connection status
  if(WiFi.status()== WL_CONNECTED){
    HTTPClient http;

    //Sending data using GET
    //String serverPath = serverName + "?var1=value1&var2=value2";
    String serverPath = serverName
                      + "?counter="     + String(counter)
                      + "&temperature=" + String(value_temperature, 1)
                      + "&humidity="    + String(value_humidity, 1)
                      + "&light1="      + String(value_photoresistor1)
                      + "&light2="      + String(value_photoresistor2)
                      + "&light3="      + String(value_photoresistor3)
                      + "&touch="       + String(value_touch)
                      + "&distance="    + String(distance, 1);

    //Your Domain name with URL path or IP address with path
    Serial.print("Connecting to ");
    Serial.println(serverPath.c_str());
    http.begin(serverPath.c_str());

    //Send HTTP GET request
    int httpResponseCode = http.GET();

    if (httpResponseCode>0) {
      Serial.print("HTTP Response code: ");
      Serial.println(httpResponseCode);
      String payload = http.getString();
      Serial.println(payload);
    }
    else {
      Serial.print("Error code: ");
      Serial.println(httpResponseCode);
    }
    // Free resources
    http.end();
  }
  else {
    Serial.println("WiFi Disconnected");
  }

  delay(5000);
}