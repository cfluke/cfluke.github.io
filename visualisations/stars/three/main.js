import * as THREE from 'three';

import {
    OrbitControls
} from 'three/addons/OrbitControls.js';


const STAR_COUNT = 10000;
const RADIUS = 50;


// ----------------------------------------------------
// Scene
// ----------------------------------------------------

const scene = new THREE.Scene();

scene.background = new THREE.Color(0x000005);


// ----------------------------------------------------
// Camera
// ----------------------------------------------------

const camera = new THREE.PerspectiveCamera(
    60,
    window.innerWidth / window.innerHeight,
    0.1,
    500
);

camera.position.set(0, 0, 90);


// ----------------------------------------------------
// Renderer
// ----------------------------------------------------

const renderer = new THREE.WebGLRenderer({
    antialias: true
});

renderer.setSize(
    window.innerWidth,
    window.innerHeight
);

renderer.setPixelRatio(
    Math.min(window.devicePixelRatio, 2)
);

document.body.appendChild(
    renderer.domElement
);


// ----------------------------------------------------
// Navigation
// ----------------------------------------------------

const controls = new OrbitControls(
    camera,
    renderer.domElement
);

controls.enableDamping = true;

controls.dampingFactor = 0.05;

controls.minDistance = 5;
controls.maxDistance = 200;


// ----------------------------------------------------
// Star data
// ----------------------------------------------------

const positions =
    new Float32Array(STAR_COUNT * 3);

const colours =
    new Float32Array(STAR_COUNT * 3);


// Keep temperatures for selection

const temperatures =
    new Float32Array(STAR_COUNT);


// ----------------------------------------------------
// Convert temperature to approximate colour
// ----------------------------------------------------

function temperatureColour(T) {

    const colour = new THREE.Color();

    if (T < 4000) {

        const t =
            THREE.MathUtils.inverseLerp(
                2500,
                4000,
                T
            );

        colour.lerpColors(
            new THREE.Color(0xff5533),
            new THREE.Color(0xffaa66),
            t
        );

    } else if (T < 7000) {

        const t =
            THREE.MathUtils.inverseLerp(
                4000,
                7000,
                T
            );

        colour.lerpColors(
            new THREE.Color(0xffaa66),
            new THREE.Color(0xffffff),
            t
        );

    } else {

        const t =
            THREE.MathUtils.inverseLerp(
                7000,
                20000,
                T
            );

        colour.lerpColors(
            new THREE.Color(0xffffff),
            new THREE.Color(0x7799ff),
            t
        );
    }

    return colour;
}


// ----------------------------------------------------
// Generate stars
// ----------------------------------------------------

for (let i = 0; i < STAR_COUNT; i++) {

    /*
     * Uniform random distribution within a sphere.
     */

    const r =
        RADIUS *
        Math.cbrt(Math.random());

    const cosTheta =
        2 * Math.random() - 1;

    const sinTheta =
        Math.sqrt(
            1 - cosTheta * cosTheta
        );

    const phi =
        2 *
        Math.PI *
        Math.random();


    const x =
        r *
        sinTheta *
        Math.cos(phi);

    const y =
        r *
        cosTheta;

    const z =
        r *
        sinTheta *
        Math.sin(phi);


    const index = i * 3;


    positions[index] =
        x;

    positions[index + 1] =
        y;

    positions[index + 2] =
        z;


    /*
     * Synthetic stellar temperature.
     *
     * Bias distribution toward cooler stars.
     */

    const temperature =
        2500 +
        17500 *
        Math.pow(
            Math.random(),
            3
        );

    temperatures[i] =
        temperature;


    const colour =
        temperatureColour(
            temperature
        );


    colours[index] =
        colour.r;

    colours[index + 1] =
        colour.g;

    colours[index + 2] =
        colour.b;
}


// ----------------------------------------------------
// Three.js geometry
// ----------------------------------------------------

const geometry =
    new THREE.BufferGeometry();


geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
        positions,
        3
    )
);


geometry.setAttribute(
    'color',
    new THREE.BufferAttribute(
        colours,
        3
    )
);


// ----------------------------------------------------
// Star appearance
// ----------------------------------------------------

const material =
    new THREE.PointsMaterial({

        size: 0.25,

        vertexColors: true,

        sizeAttenuation: true
    });


const stars =
    new THREE.Points(
        geometry,
        material
    );


scene.add(stars);


// ----------------------------------------------------
// Selection
// ----------------------------------------------------

const raycaster =
    new THREE.Raycaster();


raycaster.params.Points.threshold =
    0.8;


const pointer =
    new THREE.Vector2();


function selectStar(x, y) {

    pointer.x =
        (x / window.innerWidth) * 2 - 1;

    pointer.y =
        -(y / window.innerHeight) * 2 + 1;


    raycaster.setFromCamera(
        pointer,
        camera
    );


    const intersections =
        raycaster.intersectObject(
            stars
        );


    if (intersections.length === 0) {
        return;
    }


    const starIndex =
        intersections[0].index;


    const i =
        starIndex * 3;


    const sx =
        positions[i];

    const sy =
        positions[i + 1];

    const sz =
        positions[i + 2];


    const temperature =
        temperatures[
            starIndex
        ];


    document.getElementById(
        'info'
    ).innerHTML =

        `Star ${starIndex}<br>` +

        `x = ${sx.toFixed(2)}<br>` +

        `y = ${sy.toFixed(2)}<br>` +

        `z = ${sz.toFixed(2)}<br>` +

        `T = ${temperature.toFixed(0)} K`;
}


// ----------------------------------------------------
// Distinguish clicking from dragging
// ----------------------------------------------------

let downX;
let downY;


renderer.domElement.addEventListener(
    'pointerdown',

    event => {

        downX =
            event.clientX;

        downY =
            event.clientY;
    }
);


renderer.domElement.addEventListener(
    'pointerup',

    event => {

        const distance =
            Math.hypot(

                event.clientX - downX,

                event.clientY - downY
            );


        if (distance < 5) {

            selectStar(
                event.clientX,
                event.clientY
            );
        }
    }
);


// ----------------------------------------------------
// Resize
// ----------------------------------------------------

window.addEventListener(
    'resize',

    () => {

        camera.aspect =
            window.innerWidth /
            window.innerHeight;


        camera.updateProjectionMatrix();


        renderer.setSize(
            window.innerWidth,
            window.innerHeight
        );
    }
);


// ----------------------------------------------------
// Render loop
// ----------------------------------------------------

function animate() {

    controls.update();

    renderer.render(
        scene,
        camera
    );
}


renderer.setAnimationLoop(
    animate
);
