let http = require('http').createServer(handler);
let fs = require('fs');
let url = require('url');
let Gpio = require('onoff').Gpio;
let pigpio = require('pigpio');

let blueLED = new Gpio(17, 'out');
let redLED = new Gpio(27, 'out');
let servo = new pigpio.Gpio(4, { mode: pigpio.Gpio.OUTPUT });

http.listen(9000);

const LIGHT_THRESHOLD = 2000;
const CAR_DISTANCE_CM = 10;
const FAN_ON_TEMP = 25.0;
const EXIT_OPEN_SECONDS = 10;
const OFFLINE_AFTER = 15;
const POS_CLOSE = 15;
const POS_OPEN = 95;

let state = {
    lastSeen: 0,
    connected: false,
    temperature: 0,
    humidity: 0,
    distance: 0,
    touch: false,
    spots: [
        { id: 1, light: 0, occupied: false },
        { id: 2, light: 0, occupied: false },
        { id: 3, light: 0, occupied: false }
    ],
    barrierOpen: false,
    mode: 'auto',
    exitUntil: 0,
    fanOn: false,
    events: []
};

function now() {
    return Date.now() / 1000;
}

function log(kind, text) {
    state.events.unshift({ kind: kind, text: text, t: now() });
    state.events = state.events.slice(0, 20);
}

function freeSpots() {
    return state.spots.filter(s => !s.occupied).length;
}

function servoAngle(angle) {
    servo.servoWrite(Math.round(500 + angle / 180 * 2000));
}

function updateOutputs() {
    let full = freeSpots() == 0;
    blueLED.writeSync(full ? 0 : 1);
    redLED.writeSync(full ? 1 : 0);
    servoAngle(state.barrierOpen ? POS_OPEN : POS_CLOSE);
}

function decideBarrier() {
    let wantOpen;
    if (state.mode == 'auto') {
        let carWaiting = state.distance > 0 && state.distance < CAR_DISTANCE_CM;
        wantOpen = (carWaiting && freeSpots() > 0) || now() < state.exitUntil;
    } else {
        wantOpen = state.mode == 'open';
    }
    if (wantOpen != state.barrierOpen) {
        log('barrier', wantOpen ? 'Barrier opened' : 'Barrier closed');
    }
    state.barrierOpen = wantOpen;
    updateOutputs();
}

function updateFromESP32(q) {
    state.lastSeen = now();
    if (!state.connected) {
        console.log('ESP32 connected');
        state.connected = true;
    }
    state.temperature = Number(q.temperature);
    state.humidity = Number(q.humidity);
    state.distance = Number(q.distance);

    let touch = Number(q.touch) == 1;
    if (touch && !state.touch) {
        state.mode = state.barrierOpen ? 'close' : 'open';
        log('info', 'Touch sensor pressed, barrier set to ' + state.mode);
    }
    state.touch = touch;

    state.spots.forEach(function (spot) {
        spot.light = Number(q['light' + spot.id]);
        let occupied = spot.light < LIGHT_THRESHOLD;
        if (occupied != spot.occupied) {
            if (occupied) {
                log('in', 'Car parked in spot ' + spot.id);
            } else {
                log('out', 'Car left spot ' + spot.id);
                state.exitUntil = now() + EXIT_OPEN_SECONDS;
            }
        }
        spot.occupied = occupied;
    });

    let fan = state.temperature > FAN_ON_TEMP;
    if (fan != state.fanOn) {
        log('fan', fan ? 'Fan on' : 'Fan off');
    }
    state.fanOn = fan;

    decideBarrier();
}

function status() {
    let free = freeSpots();
    let line1 = free == 0 ? 'Garage full' : 'Free spots: ' + free + '/3';
    let line2 = 'T:' + Math.round(state.temperature) + 'C H:' + Math.round(state.humidity) + '%';
    return {
        esp32_online: state.connected,
        free: free,
        total: state.spots.length,
        spots: state.spots,
        barrier: { open: state.barrierOpen, mode: state.mode },
        distance_cm: state.distance,
        temperature: state.temperature,
        humidity: state.humidity,
        fan_on: state.fanOn,
        touch: state.touch,
        lcd: [line1, line2],
        events: state.events
    };
}

updateOutputs();

setInterval(function () {
    if (state.connected && now() - state.lastSeen > OFFLINE_AFTER) {
        console.error('Error: ESP32 is not connected');
        state.connected = false;
    }
}, 1000);

function handler(req, res) {
    let address = url.parse(req.url, true);

    if (address.pathname == '/' && Object.keys(address.query).length > 0) {
        updateFromESP32(address.query);
        console.log('ESP32 data received:', address.query);
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end(state.barrierOpen ? 'open' : 'close');
    }

    if (address.pathname == '/api/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(status()));
    }

    if (address.pathname == '/api/barrier') {
        let body = '';
        req.on('data', function (chunk) {
            body += chunk;
        });
        req.on('end', function () {
            state.mode = JSON.parse(body).action;
            log('info', 'Barrier set to ' + state.mode + ' from the dashboard');
            decideBarrier();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ ok: true }));
        });
        return;
    }

    fs.readFile(__dirname + '/public/index.html', function (err, data) {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.write(data);
        return res.end();
    });
}

process.on('SIGINT', function () {
    blueLED.writeSync(0);
    redLED.writeSync(0);
    blueLED.unexport();
    redLED.unexport();
    servo.servoWrite(0);
    process.exit();
});