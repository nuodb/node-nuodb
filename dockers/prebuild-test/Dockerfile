ARG NODE_MAJOR=22

FROM node:${NODE_MAJOR}-bookworm

RUN apt-get -y update && apt-get install -y locales

RUN sed -i '/en_US.UTF-8/s/^# //g' /etc/locale.gen && \
    locale-gen
ENV LANG en_US.UTF-8
ENV LANGUAGE en_US:en
ENV LC_ALL en_US.UTF-8

WORKDIR /src

COPY package.json package-lock.json /src/
RUN npm ci --ignore-scripts && npm rebuild segfault-handler

COPY . /src
RUN mkdir -p build/Release && \
    tar -xzf .prebuild-test/prebuild.tar.gz --strip-components=1 -C build/Release && \
    rm -rf .prebuild-test

CMD ["npm", "run", "test-prebuild"]
