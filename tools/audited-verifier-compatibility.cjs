'use strict';

const {verifierFingerprint:actualFingerprint}=require('./verifier/verify.cjs');
const OLD='4a52404b07cb6a78944c5073de19a46cefc7f73efd82bb56490abe1b2f35d79f';
const MAGICIANS_CATALOG='22dee8233571960694a09ff1f6934454cacbee1e2010aff81a02de369a91f5f3';
const PREVIOUS='3fd07e5bdf54fec2e699e88e6e507c9cff77eb4f152ce4afd429e0e728625553';
const LIFECYCLE='c4afb33f1a05816cfd54cd45a19094925f75a10daa393bc9945fcc31e1708375';
const ARCHIVED_PAIR='c388431995ea5bea893c6042aab7bcec5c9d0ea4a10954e37b02e70c0e0a487d';
const CURRENT='64dc633d839174a6b028537b7491dca633344e2f99b1bb569c2ed10d9069c8ad';
const CANDY='d6aa485d1109661f54a82d56aa7d3ca1736bd90f22ef467ea9822b0cb58faa97';
const ENGINE='7203ead74e290932abafe7f45ae5d121b5e1488b788f7dbe9ea95c8eb30d1ed1';
const VERSION='polytrack-native-bounded-v1';
const ADDED_TRACK='b978a8ebb3d822bfcafa592234bfe65d6f09181038a07230ef9acfc17151a22f';
const UPLINK='99fe53184c661a29a6b9125af16897c54c6ce228df05b22b8f3cd504ff9e8b37';
const PHANTOM='01c22a52c55af8b7efc1a72583d8fe6220dc7800d32518be04f11f8ea565a3ca';
const PICKLE='b001c197c264cec633dc4a88705ab0f6c1eaaba718da43e7adfe12177c7d35b5';
const HASH=/^[a-f0-9]{64}$/;

// Only the current verifier can attest Candy. Each older revision retains its original exclusions.
// Independent engine, version, content, geometry, replay and review checks still apply.
function verifierFingerprintsCompatible(witness,current,context={}){
  if(!HASH.test(witness||'')||!HASH.test(current||''))return false;
  if(witness===current)return true;
  return actualFingerprint===CURRENT&&[OLD,MAGICIANS_CATALOG,PREVIOUS,LIFECYCLE,ARCHIVED_PAIR].includes(witness)&&current===CURRENT&&
    context.witnessEngineDigest===ENGINE&&context.currentEngineDigest===ENGINE&&
    context.witnessVerifierVersion===VERSION&&context.currentVerifierVersion===VERSION&&
    HASH.test(context.trackId||'')&&context.trackId!==CANDY&&
    (witness===ARCHIVED_PAIR||(context.trackId!==PHANTOM&&context.trackId!==PICKLE))&&
    (witness===PREVIOUS||witness===LIFECYCLE||witness===ARCHIVED_PAIR||context.trackId!==UPLINK)&&
    (witness!==OLD||context.trackId!==ADDED_TRACK);
}

module.exports={verifierFingerprintsCompatible};
